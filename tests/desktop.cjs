'use strict';

// Node launches this file a second time as the Electron entry point. Only this
// test process replaces native dialogs and suppresses the window.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

function launch() {
  const electron = process.env.FOLIO_ELECTRON || require('electron');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-desktop-'));
  const profile = path.join(root, 'profile');
  fs.mkdirSync(profile);
  const env = { ...process.env, FOLIO_TEST_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const result = spawnSync(electron, [__filename, '--user-data-dir=' + profile], {
      env,
      stdio: 'inherit',
      windowsHide: true,
      timeout: 90000,
    });
    if (result.error) throw result.error;
    const report = path.join(profile, 'result.txt');
    const message = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : 'No desktop test report';
    assert.equal(result.status, 0, message);
    assert.equal(message, 'ok');
    console.log(
      'Desktop passed: credentials, attachments, previews, locking, encrypted backups and recovery.'
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}

async function run(app, profile) {
  const { dialog, shell, clipboard, powerMonitor } = require('electron');
  // Keep the real operating system clipboard completely out of the test.
  let copied = '';
  clipboard.writeText = (value) => {
    copied = value;
  };
  clipboard.readText = () => copied;
  clipboard.clear = () => {
    copied = '';
  };
  const exported = path.join(profile, 'export.folio');
  const incoming = path.join(profile, 'incoming.folio');
  const master = 'Fictional Folio master 2026!';
  const wrong = 'Different synthetic phrase 456!';
  const fixture = {
    title: 'Test storage account',
    username: 'offline-fixture@example.org',
    url: 'https://fixture.example.org/',
    password: 'Test only! <&> "unpublished" 470',
  };
  const article = {
    title: 'Home network & wiring',
    body: '## After a power outage\n\nStart the **modem** first. Once it connects, turn on the router and then the access points.',
  };
  const work = path.dirname(profile);
  const note = path.join(work, 'Maintenance & safety.txt');
  const manual = path.join(work, 'Equipment manual.pdf');
  const savedManual = path.join(work, 'Restored copy.pdf');
  const contents = 'Sample instructions <img src="bogus" onerror="fail()"> for fixture 3141';
  fs.writeFileSync(note, contents);
  const picture = path.join(work, 'Network diagram.png');
  fs.copyFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), picture);
  let selection = [manual, note, picture];
  let cancelSave = false;
  function assertProtected(file) {
    const bytes = fs.readFileSync(file);
    assert.ok(bytes.length > 0);
    for (const value of [
      master,
      fixture.username,
      fixture.password,
      fixture.title,
      article.title,
      contents,
      path.basename(manual),
      'Folio binary test fixture',
    ]) {
      for (const encoding of ['utf8', 'utf16le']) {
        assert.equal(
          bytes.includes(Buffer.from(value, encoding)),
          false,
          'Plaintext in ' + path.basename(file)
        );
      }
    }
  }
  const errors = [];
  const updateRequests = [];
  let updateMode = 'current';
  globalThis.fetch = async (url, options) => {
    updateRequests.push(url);
    if (updateMode === 'offline') throw new Error('offline');
    if (updateMode === 'delay')
      return new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
      });
    return Response.json({
      tag_name: 'v' + require('../package.json').version,
      draft: false,
      prerelease: false,
    });
  };
  const urls = [];
  let confirmImport = false;
  dialog.showSaveDialog = async (_, options) =>
    options.title.includes('unencrypted')
      ? { canceled: cancelSave, filePath: savedManual }
      : { canceled: false, filePath: exported };
  dialog.showOpenDialog = async (_, options) =>
    options.properties.includes('multiSelections')
      ? { canceled: !selection.length, filePaths: selection }
      : { canceled: false, filePaths: [incoming] };
  dialog.showMessageBox = async () => ({ response: confirmImport ? 1 : 0 });
  dialog.showMessageBoxSync = () => {
    errors.push('Unexpected discard prompt');
    return 1;
  };
  dialog.showErrorBox = (title, text) => errors.push(title + ' ' + text);
  shell.openExternal = async (url) => urls.push(url);

  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  const created = once(app, 'browser-window-created');
  require('../main.cjs');
  const [, win] = await created;
  win.show = () => {};
  let viewer;
  app.on('browser-window-created', (_event, child) => {
    viewer = child;
    child.show = () => {};
  });
  const page = win.webContents;
  page.setBackgroundThrottling(false);
  page.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  page.on('preload-error', (_event, _path, error) => errors.push(error.message));
  const evaluate = (fn, input) =>
    page.executeJavaScript('(' + fn + ')(' + JSON.stringify(input) + ')', true);
  const load = () => evaluate(() => window.folio.load());
  const click = (selector) => evaluate((s) => document.querySelector(s).click(), selector);
  const fill = (values) =>
    evaluate((entries) => {
      for (const [id, value] of Object.entries(entries)) {
        const field = document.getElementById(id);
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }, values);
  const rejected = async (fn, input) => {
    await assert.rejects(evaluate(fn, input));
  };
  async function enterPassword(initial) {
    await fill({ 'master-password': master, ...(initial ? { 'master-confirm': master } : {}) });
    await evaluate(() => document.querySelector('#security-form').requestSubmit());
    await waitFor(() => !!document.querySelector('#main .favorite-card'), 'starter favorites');
    assert.equal(await evaluate(() => window.folio.status()), 'open');
  }
  async function waitFor(condition, description) {
    for (let n = 0; n < 160; n++) {
      if (await evaluate(condition)) return;
      await delay(50);
    }
    const text = await evaluate(() => document.body.innerText.slice(-700));
    throw new Error('Waiting for ' + description + '\n' + errors.join('\n') + '\n' + text);
  }
  async function reload() {
    const loaded = once(page, 'did-finish-load');
    page.reload();
    await loaded;
    await waitFor(() => !!document.querySelector('[data-action=new]'), 'library toolbar');
  }

  await once(page, 'did-finish-load');
  assert.equal(app.getPath('userData'), profile);
  assert.equal(win.isVisible(), false);
  assert.equal(await evaluate(() => typeof require), 'undefined');
  await waitFor(() => !!document.querySelector('#master-confirm'), 'master password setup');
  if (process.env.FOLIO_SETUP_SCREENSHOT) {
    await evaluate(async () => {
      await document.fonts.ready;
    });
    await delay(450);
    fs.writeFileSync(
      path.resolve(process.env.FOLIO_SETUP_SCREENSHOT),
      (await page.capturePage()).toPNG()
    );
  }
  assert.equal(await evaluate(() => window.folio.status()), 'new');
  assert.equal(fs.existsSync(path.join(profile, 'folio.sqlite3')), false);
  assert.equal(fs.existsSync(path.join(profile, 'folio.vault')), false);
  await rejected(() => window.folio.load());
  await rejected(() => window.folio.checkForUpdates());
  await enterPassword(true);
  assert.deepEqual(updateRequests, []);
  assertProtected(path.join(profile, 'folio.vault'));
  if (process.env.FOLIO_SCREENSHOT) {
    await evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(Array.from(document.images, (image) => image.decode()));
    });
    await delay(450);
    const screenshot = await page.capturePage();
    assert.ok(!screenshot.isEmpty());
    const target = path.resolve(process.env.FOLIO_SCREENSHOT);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, screenshot.toPNG());
  }

  await click('[data-action=settings]');
  if (process.env.FOLIO_UPDATES_SCREENSHOT) {
    await waitFor(() => document.querySelector('dialog').open, 'settings dialog');
    await evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await delay(500);
    fs.writeFileSync(
      path.resolve(process.env.FOLIO_UPDATES_SCREENSHOT),
      (await page.capturePage()).toPNG()
    );
  }
  await click('[data-action=check-updates]');
  await waitFor(
    () => document.querySelector('dialog h2')?.textContent === 'Folio is up to date',
    'latest version'
  );
  assert.deepEqual(updateRequests, ['https://api.github.com/repos/gavinforsberg/Folio/releases/latest']);
  await click('#dialog [data-action=settings]');
  updateMode = 'offline';
  await click('[data-action=check-updates]');
  await waitFor(
    () => document.querySelector('dialog h2')?.textContent === 'Update unsuccessful',
    'offline error'
  );
  updateMode = 'delay';
  await click('#dialog [data-action=check-updates]');
  await waitFor(() => !!document.querySelector('#stop-update'), 'cancel available');
  await click('#stop-update');
  await waitFor(() => !!document.querySelector('.update-setting'), 'cancel check');
  await click('#dialog [data-action=close]');
  assert.equal(updateRequests.length, 3);
  const binary = await page.printToPDF({ printBackground: true });
  assert.ok(binary.subarray(0, 5).equals(Buffer.from('%PDF-')));
  fs.writeFileSync(manual, binary);
  await click('[data-action=new]');
  await waitFor(
    () => !!document.querySelector('#title') && !!document.querySelector('#body'),
    'article editor'
  );
  await fill({ ...article, tags: 'network, hardware' });
  await click('[data-action=attach]');
  await waitFor(() => document.querySelectorAll('.attachment-row').length === 3, 'selected files');
  assert.equal(await evaluate(() => document.querySelector('#body').value), article.body);
  fs.unlinkSync(manual);
  await click('[data-action=save]');
  await waitFor(
    () => !document.querySelector('#title') && document.body.innerText.includes('Home network & wiring'),
    'saved article'
  );
  await click('.attachment-row:first-child .file-link');
  for (
    let n = 0;
    n < 100 &&
    !viewer?.webContents.mainFrame.frames.some((frame) => frame.url.startsWith('chrome-extension://'));
    n++
  )
    await delay(50);
  assert.ok(
    viewer?.webContents.mainFrame.frames.some((frame) => frame.url.startsWith('chrome-extension://')),
    'PDF viewer loaded'
  );
  assert.equal(viewer.isVisible(), false);
  assert.equal(viewer.webContents.session.isPersistent(), false);
  assert.equal(await viewer.webContents.executeJavaScript('typeof window.folio'), 'undefined');
  viewer.destroy();
  await click('.attachment-row:nth-child(2) .file-link');
  await waitFor(() => !!document.querySelector('.file-content pre'), 'text preview');
  assert.equal(await evaluate(() => document.querySelector('.file-content pre').textContent), contents);
  assert.equal(await evaluate(() => !!document.querySelector('.file-content img')), false);
  await click('#dialog [data-action=close]');
  await click('.attachment-row:nth-child(3) .file-link');
  await waitFor(() => document.querySelector('.file-content img')?.naturalWidth > 0, 'image preview');
  await click('#dialog [data-action=close]');
  selection = [];
  await click('[data-action=attach]');
  await delay(100);
  assert.equal(await evaluate(() => document.querySelectorAll('.attachment-row').length), 3);
  await click('[data-action=edit]');
  await click('[data-action=remove-file]');
  await click('[data-action=back]');
  await click('[data-action=confirm]');
  assert.equal(await evaluate(() => document.querySelectorAll('.attachment-row').length), 3);
  if (process.env.FOLIO_FILES_SCREENSHOT) {
    await evaluate(() => {
      document.querySelector('#toast').hidden = true;
    });
    await delay(350);
    fs.writeFileSync(
      path.resolve(process.env.FOLIO_FILES_SCREENSHOT),
      (await page.capturePage()).toPNG()
    );
  }
  cancelSave = true;
  await click('[data-action=save-file]');
  await delay(100);
  assert.equal(fs.existsSync(savedManual), false);
  cancelSave = false;
  await reload();
  await click('[data-action=open][data-id=sample-nas]');
  await click('[data-action=add-credential]');
  await waitFor(() => !!document.querySelector('#password'), 'credential editor');
  assert.ok(
    await evaluate(() => document.querySelector('.link-options input[value="sample-nas"]').checked)
  );
  await click('[data-action=generate]');
  await waitFor(() => document.querySelector('#password').value.length >= 16, 'password generation');
  await fill(fixture);
  await click('[data-action=save]');
  await waitFor(() => !!document.querySelector('#secret-value'), 'masked credential');
  assert.equal(await evaluate(() => document.querySelector('#secret-value').value), '');
  await click('[data-action=reveal]');
  await waitFor(() => !!document.querySelector('#secret-value').value, 'explicit password reveal');
  assert.equal(await evaluate(() => document.querySelector('#secret-value').value), fixture.password);
  await click('[data-action=reveal]');
  await waitFor(() => !document.querySelector('#secret-value').value, 'password hidden');
  await click('.related [data-action=open][data-id=sample-nas]');
  await click('.linked-credentials [data-action=open]');
  await click('[data-action=edit]');
  assert.equal(await evaluate(() => document.querySelector('#password').value), '');
  await fill({ title: fixture.title + ' (edited)' });
  await click('[data-action=save]');
  await waitFor(() => !!document.querySelector('#secret-value'), 'updated credential');
  const credential = (await load()).items.find((entry) => entry.title === fixture.title + ' (edited)');
  assert.equal(credential.type, 'credential');
  assert.equal(credential.username, fixture.username);
  assert.equal(credential.url, fixture.url);
  assert.equal(Object.hasOwn(credential, 'password'), false);
  assert.equal(await evaluate((id) => window.folio.reveal(id), credential.id), fixture.password);
  await click('[data-action=copy-username]');
  assert.equal(copied, fixture.username);
  await click('[data-action=copy-password]');
  assert.equal(copied, fixture.password);

  const savedArticle = (await load()).items.find((entry) => entry.title === article.title);
  await evaluate(
    (item) => window.folio.previewAttachment(item.id, item.attachments[0].id),
    savedArticle
  );
  assert.ok(!viewer.isDestroyed());
  const locked = once(page, 'did-finish-load');
  await click('[data-action=lock]');
  await locked;
  assert.equal(viewer.isDestroyed(), true);
  assert.equal(copied, '');
  await waitFor(() => !!document.querySelector('#master-password'), 'locked library');
  assert.equal(await evaluate(() => window.folio.status()), 'locked');
  assert.equal(await evaluate(() => !!document.querySelector('#master-confirm')), false);
  assert.equal(
    await evaluate((name) => document.body.textContent.includes(name), fixture.username),
    false
  );
  await rejected(() => window.folio.load());
  await rejected(() => window.folio.pickAttachments([]));
  await rejected(() => window.folio.saveAttachment('a', 'b'));
  await rejected(() => window.folio.previewAttachment('a', 'b'));
  await rejected((id) => window.folio.reveal(id), credential.id);
  await rejected((password) => window.folio.unlock(password), wrong);
  assert.equal(await evaluate(() => window.folio.status()), 'locked');
  await enterPassword(false);
  const saved = await load();
  assert.equal(JSON.stringify(saved).includes(fixture.password), false);
  const item = saved.items.find((entry) => entry.title === article.title);
  assert.equal(item?.type, 'article');
  assert.equal(item.body, article.body);
  assert.deepEqual(
    item.attachments.map((file) => file.name),
    ['Equipment manual.pdf', 'Maintenance & safety.txt', 'Network diagram.png']
  );
  assert.equal(JSON.stringify(saved).includes(contents), false);
  await rejected((item) => window.folio.previewAttachment('unrelated', item.attachments[0].id), item);

  assert.equal(await evaluate(() => window.folio.exportBackup()), true);
  assertProtected(exported);
  const changed = structuredClone(saved);
  changed.items.find((entry) => entry.id === item.id).title = 'Changed after export';
  delete changed.items.find((entry) => entry.id === item.id).attachments;
  await evaluate((state) => window.folio.save(state), changed);
  const restore = (password) => window.folio.importBackup(password);
  const damaged = fs.readFileSync(exported);
  damaged[damaged.length - 1] ^= 1;
  fs.writeFileSync(incoming, damaged);
  await rejected(restore, master);
  fs.copyFileSync(exported, incoming);
  await rejected(restore, wrong);
  assert.equal(await evaluate(restore, master), null);
  assert.deepEqual(await load(), changed);
  confirmImport = true;
  assert.deepEqual(await evaluate(restore, master), saved);
  await reload();
  assert.deepEqual(await load(), saved);
  await click('[data-action=search]');
  await fill({ query: 'Equipment manual.pdf' });
  await click('#matches .match');
  await waitFor(() => !!document.querySelector('[data-action=save-file]'), 'search by attachment name');
  await click('[data-action=save-file]');
  await waitFor(
    () => document.querySelector('#toast').textContent.includes('copy saved'),
    'save a copy'
  );
  assert.deepEqual(fs.readFileSync(savedManual), binary);
  await click('[data-action=remove-file]');
  await click('[data-action=confirm]');
  await waitFor(() => document.querySelectorAll('.attachment-row').length === 2, 'confirmed removal');
  assert.equal(await evaluate((id) => window.folio.reveal(id), credential.id), fixture.password);
  assertProtected(path.join(profile, 'folio.vault'));
  const backups = path.join(profile, 'Backups');
  const copies = fs.readdirSync(backups);
  assert.ok(copies.some((name) => name.startsWith('daily-')));
  const recovery = copies.find((file) => file.startsWith('before-import-'));
  assert.ok(recovery);
  for (const name of copies) {
    assert.equal(path.extname(name), '.folio');
    assertProtected(path.join(backups, name));
  }
  fs.copyFileSync(path.join(backups, recovery), incoming);
  assert.deepEqual(await evaluate(restore, master), changed);
  assert.match(
    await evaluate(() => window.folio.openURL('file:///example').catch((error) => error.message)),
    /HTTP or HTTPS/
  );
  await evaluate(() => window.folio.openURL('https://example.org/'));
  assert.deepEqual(urls, ['https://example.org/']);
  await reload();
  await click('[data-action=new]');
  await fill({ title: 'Unsaved entry', body: 'Preserve this draft across an OS lock.' });
  selection = [note];
  await click('[data-action=attach]');
  await waitFor(() => !!document.querySelector('.attachment-row'), 'file in unsaved draft');
  const sessionLocked = once(page, 'did-finish-load');
  powerMonitor.emit('lock-screen');
  await sessionLocked;
  await waitFor(() => !!document.querySelector('#master-password'), 'OS session lock');
  assert.equal(await evaluate(() => window.folio.status()), 'locked');
  await fill({ 'master-password': master });
  await evaluate(() => document.querySelector('#security-form').requestSubmit());
  await waitFor(
    () => document.querySelector('#title')?.value === 'Unsaved entry',
    'encrypted unsaved draft'
  );
  assert.equal(
    await evaluate(() => document.querySelector('#body').value),
    'Preserve this draft across an OS lock.'
  );
  assert.equal(
    await evaluate(() => document.querySelector('.file-name').textContent),
    path.basename(note)
  );
  await click('[data-action=save]');
  await waitFor(() => !!document.querySelector('.file-link'), 'save restored draft with file');
  await click('.file-link');
  await waitFor(
    () => document.querySelector('.file-content pre')?.textContent.includes('3141'),
    'restored text preview'
  );
  await click('#dialog [data-action=close]');
  await click('[data-action=attach]');
  await waitFor(
    () => document.querySelectorAll('.attachment-row').length === 2,
    'attach directly to record'
  );
  await click('[data-action=settings]');
  await click('[data-action=change-password]');
  await fill({ 'current-password': master, 'master-password': wrong, 'master-confirm': wrong });
  await evaluate(() => document.querySelector('#change-form').requestSubmit());
  await waitFor(() => !document.querySelector('#dialog').open, 'password change');
  const secondLock = once(page, 'did-finish-load');
  powerMonitor.emit('suspend');
  await secondLock;
  await waitFor(() => !!document.querySelector('#master-password'), 'suspend lock');
  await rejected((value) => window.folio.unlock(value), master);
  await fill({ 'master-password': wrong });
  await evaluate(() => document.querySelector('#security-form').requestSubmit());
  await waitFor(() => !!document.querySelector('#main .favorite-card'), 'new master password');
  assert.equal(await evaluate((id) => window.folio.reveal(id), credential.id), fixture.password);
  app.once('before-quit', (event) => event.preventDefault());
  win.destroy();
  assert.deepEqual(errors, []);
}

if (process.versions.electron) {
  const { app } = require('electron');
  const profile = process.env.FOLIO_TEST_DIR;
  assert.ok(profile && profile === app.commandLine.getSwitchValue('user-data-dir'));
  function finish(error) {
    fs.writeFileSync(path.join(profile, 'result.txt'), error ? String(error.stack || error) : 'ok');
    app.exit(error ? 1 : 0);
  }
  run(app, profile).then(() => finish(), finish);
} else {
  launch();
}
