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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-desktop-'));
  const env = { ...process.env, FOLIO_TEST_DIR: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const result = spawnSync(electron, [__filename, '--user-data-dir=' + profile], {
      env,
      stdio: 'inherit',
      windowsHide: true,
      timeout: 60000,
    });
    if (result.error) throw result.error;
    const report = path.join(profile, 'result.txt');
    const message = fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : 'No desktop test report';
    assert.equal(result.status, 0, message);
    assert.equal(message, 'ok');
    console.log('Desktop passed: launch, article creation, reload, export, import and recovery.');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  }
}

async function run(app, profile) {
  const { dialog, shell } = require('electron');
  const exported = path.join(profile, 'export.json');
  const incoming = path.join(profile, 'incoming.json');
  const errors = [];
  const urls = [];
  let confirmImport = false;
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported });
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [incoming] });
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
  const page = win.webContents;
  page.setBackgroundThrottling(false);
  page.on('console-message', (details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  page.on('preload-error', (_event, _path, error) => errors.push(error.message));
  const evaluate = (fn, input) =>
    page.executeJavaScript('(' + fn + ')(' + JSON.stringify(input) + ')', true);
  const load = () => evaluate(() => window.folio.load());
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
  await waitFor(() => !!document.querySelector('#main .favorite-card'), 'starter favorites');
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

  await evaluate(() => document.querySelector('[data-action=new]').click());
  await waitFor(
    () => !!document.querySelector('#title') && !!document.querySelector('#body'),
    'article editor'
  );
  const article = { title: 'Desktop test & notes', body: '## Restore\n\nTest a **portable** backup.' };
  await evaluate((input) => {
    for (const [id, value] of Object.entries(input)) {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('[data-action=save]').click();
  }, article);
  await waitFor(
    () => !document.querySelector('#title') && document.body.innerText.includes('Desktop test & notes'),
    'saved article'
  );
  assert.ok(fs.existsSync(path.join(profile, 'folio.sqlite3')));
  await reload();
  const saved = await load();
  const item = saved.items.find((entry) => entry.title === article.title);
  assert.equal(item?.type, 'article');
  assert.equal(item.body, article.body);

  assert.equal(await evaluate(() => window.folio.exportBackup()), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(exported, 'utf8')), saved);
  fs.writeFileSync(incoming, '{}');
  assert.match(
    await evaluate(() => window.folio.importBackup().catch((error) => error.message)),
    /Folio version 1/
  );
  const replacement = structuredClone(saved);
  replacement.items.find((entry) => entry.id === item.id).title = 'Imported from backup';
  fs.writeFileSync(incoming, JSON.stringify(replacement));
  assert.equal(await evaluate(() => window.folio.importBackup()), null);
  assert.deepEqual(await load(), saved);
  confirmImport = true;
  assert.deepEqual(await evaluate(() => window.folio.importBackup()), replacement);
  await reload();
  assert.deepEqual(await load(), replacement);
  const backups = path.join(profile, 'Backups');
  const recovery = fs.readdirSync(backups).find((file) => file.startsWith('before-import-'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backups, recovery), 'utf8')), saved);
  assert.match(
    await evaluate(() => window.folio.openURL('file:///example').catch((error) => error.message)),
    /HTTP or HTTPS/
  );
  await evaluate(() => window.folio.openURL('https://example.org/'));
  assert.deepEqual(urls, ['https://example.org/']);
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
