'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openStore } = require('../storage.cjs');
const { FolioError, validate } = require('../validation.cjs');

const master = 'Sample vault passphrase 813#';
const nextMaster = 'A second sample phrase! 473';
const secret = 'Fixture value 🔐 not an account';

function sandbox(t, clock) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-test-'));
  const stores = new Set();
  function open() {
    const store = openStore(folder, clock);
    stores.add(store);
    return store;
  }
  t.after(() => {
    try {
      for (const store of stores) store.close();
    } finally {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 4 });
    }
  });
  return {
    folder,
    open,
    vault: path.join(folder, 'folio.vault'),
    backups: path.join(folder, 'Backups'),
    legacy: path.join(folder, 'folio.sqlite3'),
    exportFile: path.join(folder, 'portable.folio'),
  };
}

function sample(title = 'Storage & backups') {
  const date = '2026-01-31T18:00:00.000Z';
  const item = {
    id: 'doc-1',
    type: 'article',
    title,
    collectionId: 'lab',
    body: 'Run a test restore.\nCheck for errors. 🗃',
    tags: ['NAS', 'home'],
    favorite: true,
    createdAt: date,
    updatedAt: date,
    fields: [],
    steps: [],
    links: ['device'],
    deletedAt: null,
  };
  return {
    version: 1,
    collections: [{ id: 'lab', name: 'Home lab', color: '#1460ef', icon: 'server' }],
    items: [
      item,
      {
        ...item,
        type: 'asset',
        id: 'device',
        title: 'NAS',
        cover: 'forest',
        links: [],
        fields: [{ label: 'Model', value: 'Example' }],
      },
      {
        ...item,
        type: 'checklist',
        id: 'task',
        title: 'Backup tasks',
        collectionId: null,
        steps: [{ text: 'Verify copy', done: false }],
        deletedAt: date,
      },
    ],
  };
}

function withCredential() {
  const data = sample();
  data.items.push({
    ...data.items[0],
    id: 'router-login',
    type: 'credential',
    title: 'Router admin account',
    username: 'demo-user@example.org',
    url: 'https://gateway.example.org',
    links: ['device'],
  });
  return data;
}

function addCredential(store) {
  store.save(withCredential(), { secretUpdate: { id: 'router-login', password: secret } });
}

function makeLegacy(file, state) {
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TABLE library (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL,
      document TEXT NOT NULL CHECK (json_valid(document))
    ) STRICT`);
    db.prepare('INSERT INTO library VALUES (1,1,?)').run(JSON.stringify(state));
  } finally {
    db.close();
  }
}

function checkFiles(folder, markers) {
  for (const name of fs.readdirSync(folder, { recursive: true })) {
    const entry = path.join(folder, name);
    if (!fs.statSync(entry).isFile()) continue;
    assert.ok(!name.endsWith('.tmp'), 'Unexpected temporary file ' + name);
    const data = fs.readFileSync(entry);
    for (const marker of markers) {
      assert.equal(data.includes(marker), false, 'Plaintext in ' + name);
    }
  }
}

test('a new vault requires setup and reopening requires the original password', async (t) => {
  const { open, exportFile, vault } = sandbox(t);
  const initial = open();
  assert.equal(initial.status(), 'new');
  assert.throws(() => initial.save(sample()));
  assert.throws(() => initial.exportBackup(exportFile));
  await assert.rejects(async () => initial.setup(''));
  assert.equal(initial.status(), 'new');
  await initial.setup(master);
  assert.equal(initial.status(), 'open');
  initial.save(sample());
  initial.close();
  const before = fs.readFileSync(vault);
  const reopened = open();
  assert.equal(reopened.status(), 'locked');
  await assert.rejects(async () => reopened.setup(nextMaster));
  await assert.rejects(async () => reopened.unlock(nextMaster));
  assert.equal(reopened.status(), 'locked');
  assert.deepEqual(fs.readFileSync(vault), before);
  assert.deepEqual(await reopened.unlock(master), sample());
  assert.deepEqual(reopened.load(), sample());
  assert.throws(() => reopened.exportBackup(path.join(path.dirname(vault), 'export.json')));
});

test('credentials survive metadata edits and trash, but a purge removes the password', async (t) => {
  const { open, folder, exportFile } = sandbox(t);
  const store = open();
  await store.setup(master);
  assert.throws(() => store.save(withCredential()));
  addCredential(store);
  assert.deepEqual(store.load(), withCredential());
  assert.equal(store.reveal('router-login'), secret);
  assert.throws(() => store.reveal('device'));
  const edited = withCredential();
  const entry = edited.items.at(-1);
  entry.username = 'renamed@example.org';
  store.save(edited);
  assert.equal(store.reveal(entry.id), secret);
  store.exportBackup(exportFile);
  const newSecret = 'Second fictional value 243!';
  store.save(edited, { secretUpdate: { id: entry.id, password: newSecret } });
  assert.equal(store.reveal(entry.id), newSecret);
  entry.deletedAt = entry.updatedAt;
  store.save(edited);
  entry.deletedAt = null;
  store.save(edited);
  assert.equal(store.reveal(entry.id), newSecret);
  store.close();
  assert.throws(() => store.reveal(entry.id));
  assert.throws(() => store.load());
  assert.throws(() => store.save(edited));
  assert.throws(() => store.exportBackup(exportFile));
  const reopened = open();
  assert.deepEqual(await reopened.unlock(master), edited);
  assert.equal(reopened.reveal(entry.id), newSecret);
  reopened.save(sample());
  assert.throws(() => reopened.reveal(entry.id));
  assert.throws(() => reopened.save(withCredential()));
  checkFiles(folder, [master, secret, newSecret, entry.title, entry.url, entry.username, 'Home lab']);
});

test('a backup imports across different master passwords and preserves the destination recovery copy', async (t) => {
  const source = sandbox(t);
  const from = source.open();
  await from.setup(master);
  addCredential(from);
  from.exportBackup(source.exportFile);
  from.close();

  const { open, folder, backups } = sandbox(t);
  const to = open();
  await to.setup(nextMaster);
  to.save(sample('Previous notes'));
  await assert.rejects(async () => to.readBackup(source.exportFile, nextMaster));
  const replacement = await to.readBackup(source.exportFile, master);
  assert.deepEqual(replacement.state, withCredential());
  assert.equal(replacement.secrets['router-login'], secret);
  to.save(replacement.state, { importing: true, secrets: replacement.secrets });
  const previous = fs.readdirSync(backups).find((name) => name.startsWith('before-import-'));
  assert.ok(previous.endsWith('.folio'));
  const snapshot = await to.readBackup(path.join(backups, previous), nextMaster);
  assert.deepEqual(snapshot.state, sample('Previous notes'));
  to.close();
  const restored = open();
  assert.deepEqual(await restored.unlock(nextMaster), withCredential());
  assert.equal(restored.reveal('router-login'), secret);
  checkFiles(folder, [master, nextMaster, secret, 'Previous notes', 'Router admin account']);
});

test('password rotation verifies the current password and leaves earlier exports usable', async (t) => {
  const { open, vault, exportFile, folder } = sandbox(t);
  const store = open();
  await store.setup(master);
  addCredential(store);
  store.exportBackup(exportFile);
  const original = fs.readFileSync(vault);
  await assert.rejects(async () => store.changePassword(nextMaster, nextMaster));
  assert.deepEqual(fs.readFileSync(vault), original);
  await store.changePassword(master, nextMaster);
  store.close();
  assert.ok(!fs.readFileSync(vault).equals(original));
  const reopened = open();
  await assert.rejects(async () => reopened.unlock(master));
  assert.deepEqual(await reopened.unlock(nextMaster), withCredential());
  assert.equal(reopened.reveal('router-login'), secret);
  const previous = await reopened.readBackup(exportFile, master);
  assert.equal(previous.secrets['router-login'], secret);
  checkFiles(folder, [master, nextMaster, secret, 'Run a test restore.']);
});

test('a damaged vault or backup fails closed without replacing saved data', async (t) => {
  const { open, vault, exportFile } = sandbox(t);
  const store = open();
  await store.setup(master);
  store.save(sample());
  store.exportBackup(exportFile);
  function damaged(file) {
    const bytes = fs.readFileSync(file);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(file, bytes);
    return bytes;
  }
  damaged(exportFile);
  await assert.rejects(async () => store.readBackup(exportFile, master));
  assert.deepEqual(store.load(), sample());
  store.close();
  const bytes = damaged(vault);
  const reopened = open();
  await assert.rejects(async () => reopened.unlock(master));
  assert.equal(reopened.status(), 'locked');
  assert.deepEqual(fs.readFileSync(vault), bytes);
});

test('setup converts the v1 database and recognizable recovery files and keeps unrelated JSON', async (t) => {
  const { open, folder, legacy, backups } = sandbox(t, () => new Date(2026, 1, 2, 12));
  makeLegacy(legacy, sample('Legacy data'));
  fs.mkdirSync(backups);
  const previous = ['daily-2026-01-31', 'before-import-2026-01-29T17-55-22.001Z'];
  for (const stem of previous) {
    fs.writeFileSync(path.join(backups, stem + '.json'), JSON.stringify(sample('Prior ' + stem)));
  }
  const unrelated = path.join(backups, 'personal.json');
  fs.writeFileSync(unrelated, '{"other":42}');
  const store = open();
  assert.equal(store.status(), 'legacy');
  assert.deepEqual(await store.setup(master), sample('Legacy data'));
  assert.equal(fs.existsSync(legacy), false);
  for (const stem of previous) {
    assert.equal(fs.existsSync(path.join(backups, stem + '.json')), false);
    const snapshot = await store.readBackup(path.join(backups, stem + '.folio'), master);
    assert.deepEqual(snapshot.state, sample('Prior ' + stem));
  }
  assert.equal(fs.readFileSync(unrelated, 'utf8'), '{"other":42}');
  store.close();
  assert.deepEqual(await open().unlock(master), sample('Legacy data'));
  checkFiles(folder, [master, 'Legacy data', 'Prior daily-', 'Prior before-import-', 'Home lab']);
});

test('an invalid old library survives a refused migration', async (t) => {
  const { open, legacy, vault } = sandbox(t);
  makeLegacy(legacy, { version: 1, items: 'invalid' });
  const original = fs.readFileSync(legacy);
  const store = open();
  await assert.rejects(async () => store.setup(master));
  assert.deepEqual(fs.readFileSync(legacy), original);
  assert.equal(fs.existsSync(vault), false);
});

test('credential metadata excludes inline passwords, invalid URLs and sample IDs', () => {
  const data = withCredential();
  assert.deepEqual(validate(data), data);
  for (const invalid of [
    { password: secret },
    { username: 123 },
    { url: 'https://login:password@example.org' },
    { url: 'file:///notes' },
    { id: 'sample-credential' },
  ]) {
    const changed = structuredClone(data);
    Object.assign(changed.items.at(-1), invalid);
    assert.throws(() => validate(changed), FolioError);
  }
});

test('invalid records, references and future format versions do not replace current data', async (t) => {
  const store = sandbox(t).open();
  await store.setup(master);
  store.save(sample());
  for (const change of [
    (data) => {
      data.version = 2;
    },
    (data) => {
      data.items[0].title = ' ';
    },
    (data) => {
      data.items[0].updatedAt = 'bad';
    },
    (data) => {
      data.items[1].cover = '../other';
    },
    (data) => {
      data.items[0].extra = true;
    },
    (data) => {
      data.items[1].id = 'doc-1';
    },
    (data) => {
      data.items[2].steps[0].done = 'no';
    },
    (data) => {
      data.items[0].links.push('unknown');
    },
    (data) => {
      data.items[0].links.push('doc-1');
    },
    (data) => {
      data.collections.pop();
    },
    (data) => {
      data.collections[0].color = 'red;display:none';
    },
    (data) => {
      data.collections.push(data.collections[0]);
    },
  ]) {
    const edited = sample('Should not save');
    change(edited);
    assert.throws(() => store.save(edited), FolioError);
    assert.deepEqual(store.load(), sample());
  }
  assert.throws(() => validate(null), FolioError);
});

test('legacy backup import checks the schema, size and syntax', async (t) => {
  const { open, folder } = sandbox(t);
  const store = open();
  await store.setup(master);
  const file = path.join(folder, 'input.json');
  fs.writeFileSync(file, '{');
  await assert.rejects(async () => store.readBackup(file), FolioError);
  fs.writeFileSync(file, '{}');
  await assert.rejects(async () => store.readBackup(file), FolioError);
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify(sample()));
  assert.deepEqual((await store.readBackup(file)).state, sample());
  fs.truncateSync(file, 32 * 1024 * 1024 + 1);
  await assert.rejects(async () => store.readBackup(file), FolioError);
});

test('a failed recovery snapshot cancels import', async (t) => {
  const { open, folder, backups } = sandbox(t);
  const store = open();
  await store.setup(master);
  store.save(sample('Previous'));
  fs.renameSync(backups, path.join(folder, 'Old'));
  fs.writeFileSync(backups, 'occupied');
  try {
    assert.throws(() => store.save(sample('Rejected'), { importing: true, secrets: {} }));
    assert.deepEqual(store.load(), sample('Previous'));
  } finally {
    fs.unlinkSync(backups);
    fs.renameSync(path.join(folder, 'Old'), backups);
  }
  store.save(sample('Resumed'));
  assert.deepEqual(store.load(), sample('Resumed'));
});

test('retention rotates daily and pre-import snapshots separately and keeps user files', async (t) => {
  let day = 1;
  const { open, backups } = sandbox(t, () => new Date(2026, 0, day, 12));
  const store = open();
  await store.setup(master);
  store.save(sample('First'));
  store.exportBackup(path.join(backups, 'daily-personal.folio'));
  for (day = 2; day <= 10; day++) {
    store.save(sample(String(day)), { importing: true, secrets: {} });
  }
  store.save(sample('Before closing'));
  store.save(sample('Last'));
  store.close();
  const names = fs.readdirSync(backups);
  assert.equal(names.filter((name) => name.startsWith('before-import-')).length, 7);
  assert.equal(names.length, 15);
  const reopened = open();
  await reopened.unlock(master);
  for (const [name, title] of [
    ['personal', 'First'],
    ['2026-01-10', '10'],
    ['2026-01-11', 'Last'],
  ]) {
    const backup = await reopened.readBackup(path.join(backups, 'daily-' + name + '.folio'), master);
    assert.deepEqual(backup.state, sample(title));
  }
});

test('a stale connection cannot overwrite a newer revision', async (t) => {
  const { open } = sandbox(t);
  const a = open();
  await a.setup(master);
  a.save(sample('Initial'));
  const b = open();
  await b.unlock(master);
  a.save(sample('Latest'));
  assert.throws(() => b.save(sample('Stale')), FolioError);
  b.close();
  a.close();
  assert.deepEqual(await open().unlock(master), sample('Latest'));
});

test('recreating a missing vault preserves the only daily backup', async (t) => {
  const { open, backups, vault } = sandbox(t);
  const first = open();
  await first.setup(master);
  addCredential(first);
  first.close();
  fs.renameSync(vault, vault + '.missing');
  const replacement = open();
  assert.equal(replacement.status(), 'recovery');
  await replacement.setup(nextMaster);
  replacement.save(sample());
  const archive = fs.readdirSync(backups).find((n) => n.startsWith('Previous-'));
  const dir = path.join(backups, archive);
  const old = await replacement.readBackup(path.join(dir, fs.readdirSync(dir)[0]), master);
  assert.equal(old.secrets['router-login'], secret);
  assert.deepEqual(old.state, withCredential());
});

test('a failed final rotation rename resumes with the new password', async (t) => {
  const { open, backups } = sandbox(t);
  const store = open();
  await store.setup(master);
  addCredential(store);
  const rename = fs.renameSync;
  const fault = t.mock.method(fs, 'renameSync', (from, to) => {
    if (path.basename(from).startsWith('.rotate-')) throw new Error('simulated interruption');
    return rename(from, to);
  });
  await assert.rejects(store.changePassword(master, nextMaster), /Reopen Folio/);
  assert.equal(store.status(), 'locked');
  fault.mock.restore();
  const resumed = open();
  assert.deepEqual(await resumed.unlock(nextMaster), withCredential());
  const snapshot = path.join(
    backups,
    fs.readdirSync(backups).find((n) => n.startsWith('daily-'))
  );
  assert.equal((await resumed.readBackup(snapshot, nextMaster)).secrets['router-login'], secret);
  await assert.rejects(resumed.readBackup(snapshot, master));
});

test('draft ciphertext is separate from exports and cannot be read until unlocked', async (t) => {
  const { open, exportFile } = sandbox(t);
  const store = open();
  await store.setup(master);
  store.save(sample());
  const draft = store.sealDraft({ password: secret });
  assert.equal(draft.includes(secret), false);
  store.close();
  assert.throws(() => store.openDraft(draft));
  await store.unlock(master);
  assert.equal(store.openDraft(draft).password, secret);
  fs.writeFileSync(exportFile, draft);
  await assert.rejects(store.readBackup(exportFile, master));
});

test('attachments are portable, encrypted and retained through password changes and recovery', async (t) => {
  const source = sandbox(t);
  const dest = sandbox(t);
  const store = source.open();
  const other = dest.open();
  await store.setup(master);
  await other.setup(nextMaster);
  addCredential(store);
  const text = 'Synthetic attachment for backup testing 🔐';
  const name = 'Switch schematic & parts.PDF';
  const file = path.join(source.folder, name);
  const bytes = Buffer.concat([Buffer.from(text), Buffer.from([0, 128, 255, 0, 10])]);
  fs.writeFileSync(file, bytes);
  const record = store.load();
  const [attachment] = store.stageAttachments([file]);
  fs.unlinkSync(file);
  const login = record.items.at(-1);
  login.attachments = [attachment];
  store.save(record);
  assert.deepEqual(store.load(), record);
  assert.deepEqual(Object.keys(attachment).sort(), ['id', 'name', 'size']);
  assert.equal(attachment.name, name);
  assert.deepEqual(store.attachment(login.id, attachment.id).bytes, bytes);
  assert.throws(() => store.attachment('device', attachment.id), FolioError);
  store.exportBackup(source.exportFile);
  store.close();
  assert.throws(() => store.attachment(login.id, attachment.id), /Unlock/);
  await store.unlock(master);
  await store.changePassword(master, nextMaster);
  store.close();
  await store.unlock(nextMaster);
  assert.equal(store.reveal(login.id), secret);
  const backup = path.join(source.backups, fs.readdirSync(source.backups)[0]);
  const daily = await store.readBackup(backup);
  assert.deepEqual(daily.files.get(attachment.id), bytes);
  const imported = await other.readBackup(source.exportFile, master);
  other.save(imported.state, { importing: true, secrets: imported.secrets, files: imported.files });
  assert.deepEqual(other.attachment(login.id, attachment.id).bytes, bytes);
  assert.equal(other.reveal(login.id), secret);
  other.save(sample(), { importing: true });
  const recovery = fs.readdirSync(dest.backups).find((name) => name.startsWith('before-import-'));
  const original = await other.readBackup(path.join(dest.backups, recovery));
  assert.deepEqual(original.files.get(attachment.id), bytes);
  for (const { folder } of [source, dest]) checkFiles(folder, [text, name, secret]);
  const damaged = fs.readFileSync(source.exportFile);
  damaged[damaged.length - 18] ^= 1;
  fs.writeFileSync(source.exportFile, damaged);
  await assert.rejects(other.readBackup(source.exportFile, master), FolioError);
  assert.deepEqual(other.load(), sample());
});

test('attachment references survive reordering, duplication, trash and undo, and prune on last removal', async (t) => {
  const { folder, open, vault } = sandbox(t);
  const store = open();
  await store.setup(master);
  const files = ['Guide.md', 'Specs.docx', 'Empty.txt'].map((n) => path.join(folder, n));
  const original = [Buffer.from('guide'), Buffer.from([0xff, 0x0, 0x1]), Buffer.alloc(0)];
  files.forEach((file, i) => fs.writeFileSync(file, original[i]));
  const doc = sample();
  const [guide, specs] = store.stageAttachments(files.slice(0, 2));
  const [empty] = store.stageAttachments([files[2]], [guide.id, specs.id]);
  const [article, asset, task] = doc.items;
  article.attachments = [guide, specs];
  asset.attachments = [specs, empty];
  task.attachments = [guide];
  store.save(doc);
  doc.items.reverse();
  article.attachments = [];
  store.save(doc);
  assert.throws(() => store.attachment(article.id, guide.id), FolioError);
  assert.throws(() => store.attachment(task.id, guide.id), FolioError);
  assert.deepEqual(store.attachment(asset.id, specs.id).bytes, original[1]);
  assert.deepEqual(store.attachment(asset.id, empty.id).bytes, original[2]);
  task.deletedAt = null;
  store.save(doc);
  assert.deepEqual(store.attachment(task.id, guide.id).bytes, original[0]);
  delete task.attachments;
  delete asset.attachments;
  delete article.attachments;
  store.save(doc);
  const clean = fs.readFileSync(vault);
  article.attachments = [guide];
  assert.throws(() => store.save(doc), FolioError);
  assert.deepEqual(fs.readFileSync(vault), clean);
  assert.deepEqual(fs.readFileSync(files[0]), original[0]);
});

test('attachment limits, identity, discard, filenames and export boundaries are enforced', async (t) => {
  const { folder, open } = sandbox(t);
  const store = open();
  await store.setup(master);
  const state = sample();
  const file = path.join(folder, 'note.txt');
  fs.writeFileSync(file, 'attachment fixture');
  const [info] = store.stageAttachments([file]);
  const item = state.items[0];
  for (const name of [
    '../path.pdf',
    'folder\\file.pdf',
    'C:report.pdf',
    'evil.exe',
    'x\u202etxt.pdf',
    'CON.pdf',
    'nul .pdf',
    'bad\nname.md',
    'x.txt:foo.txt',
    'bad.svg',
  ]) {
    item.attachments = [{ ...info, name }];
    assert.throws(() => validate(state), FolioError);
  }
  for (const invalid of [
    { ...info, size: -1 },
    { ...info, size: 1.5 },
    { ...info, size: 25 * 1024 * 1024 + 1 },
    { ...info, bytes: 'foo' },
    { ...info, id: '__proto__' },
  ]) {
    item.attachments = [invalid];
    assert.throws(() => validate(state), FolioError);
  }
  item.attachments = [info, info];
  assert.throws(() => validate(state), FolioError);
  item.attachments = Array.from({ length: 5 }, () => ({
    ...info,
    id: crypto.randomUUID(),
    size: 25 * 1024 * 1024,
  }));
  assert.throws(() => validate(state), /100 MiB/);
  item.attachments.pop();
  validate(state);
  item.attachments = [{ ...info, name: 'renamed.txt' }];
  assert.throws(() => store.save(state), FolioError);
  item.attachments = [info];
  store.discardAttachments();
  assert.throws(() => store.save(state), FolioError);
  const big = path.join(folder, 'too large.pdf');
  fs.writeFileSync(big, '');
  fs.truncateSync(big, 25 * 1024 * 1024 + 1);
  assert.throws(() => store.stageAttachments([file, big]), /25 MiB/);
  assert.throws(() => store.stageAttachments([folder]), FolioError);
  item.attachments = store.stageAttachments([file]);
  store.save(state);
  const id = item.attachments[0].id;
  assert.throws(() => store.exportAttachment(item.id, id, path.join(folder, 'copy.txt')), /outside/);
  assert.throws(() => store.exportAttachment(item.id, id, path.join(folder, 'copy.pdf')), /extension/);
  assert.throws(() => store.exportAttachment(item.id, id, path.join(folder, 'folio.vault')), FolioError);
  assert.deepEqual(store.load(), state);
});

test('network configurations stay encrypted and survive backup, restore and export byte for byte', async (t) => {
  const src = sandbox(t),
    dest = sandbox(t),
    store = src.open(),
    restored = dest.open();
  await store.setup(master);
  await restored.setup(nextMaster);
  const state = sample(),
    asset = state.items[1];
  const marker = 'synthetic network backup data';
  const types = [
    'unifi',
    'UNF',
    'cfg',
    'conf',
    'config',
    'ovpn',
    'bin',
    'backup',
    'zip',
    'tar.gz',
    'rsc',
    'yaml',
    'ini',
    'properties',
  ];
  const sources = types.map((ext, i) => {
    const file = path.join(dest.folder, 'Test config.' + ext);
    fs.writeFileSync(file, Buffer.concat([Buffer.from(marker), Buffer.from([0, i, 253, 254])]));
    return file;
  });
  asset.attachments = store.stageAttachments(sources);
  store.save(state);
  store.exportBackup(src.exportFile);
  store.close();
  checkFiles(src.folder, [marker, 'Test config.']);
  const data = await restored.readBackup(src.exportFile, master);
  restored.save(data.state, { importing: true, files: data.files, secrets: data.secrets });
  for (const [i, file] of asset.attachments.entries()) {
    const output = path.join(src.folder, file.name);
    restored.exportAttachment(asset.id, file.id, output);
    assert.deepEqual(fs.readFileSync(output), fs.readFileSync(sources[i]));
  }
});
