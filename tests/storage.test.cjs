'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FolioError, openStore, readBackup, validate } = require('../storage.cjs');

function tempFolder(t, close = () => {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-test-'));
  t.after(() => {
    close();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  return folder;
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

test('first launch, SQLite reopen and portable export round trip', (t) => {
  const folder = tempFolder(t, () => reopened.close());
  const backup = path.join(folder, 'portable.json');
  const initial = openStore(folder);
  assert.throws(() => initial.save(sample()), FolioError);
  assert.equal(initial.load(), null);
  assert.throws(() => initial.exportBackup(backup), FolioError);
  initial.save(sample());
  initial.close();
  const reopened = openStore(folder);
  assert.deepEqual(reopened.load(), sample());
  assert.throws(() => reopened.exportBackup(path.join(folder, 'folio.sqlite3')), FolioError);
  reopened.exportBackup(backup);
  assert.deepEqual(readBackup(backup), sample());
  reopened.save(sample('Revised'));
  reopened.exportBackup(backup);
  assert.deepEqual(readBackup(backup), sample('Revised'));
  assert.equal(
    fs.readdirSync(folder).some((f) => f.endsWith('.tmp')),
    false
  );
});

test('invalid records, references and future format versions do not replace current data', (t) => {
  const store = openStore(tempFolder(t, () => store.close()));
  store.load();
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

test('backup reader rejects malformed, oversized and unsupported input', (t) => {
  const file = path.join(tempFolder(t), 'input.json');
  fs.writeFileSync(file, '{');
  assert.throws(() => readBackup(file), /invalid JSON/);
  fs.writeFileSync(file, '{}');
  assert.throws(() => readBackup(file), /version 1/);
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify(sample()));
  assert.deepEqual(readBackup(file), sample());
  fs.truncateSync(file, 32 * 1024 * 1024 + 1);
  assert.throws(() => readBackup(file), /32 MB/);
});

test('an import snapshots the previous library and a failed snapshot cancels replacement', (t) => {
  const folder = tempFolder(t, () => store.close());
  const backups = path.join(folder, 'Backups');
  const store = openStore(folder);
  store.load();
  store.save(sample('Previous'));
  store.save(sample('New'), { importing: true });
  assert.deepEqual(store.load(), sample('New'));
  const previous = fs.readdirSync(backups).find((name) => name.startsWith('before-import-'));
  assert.deepEqual(readBackup(path.join(backups, previous)), sample('Previous'));
  fs.renameSync(backups, path.join(folder, 'Old'));
  fs.writeFileSync(backups, 'occupied');
  try {
    assert.throws(() => store.save(sample('Rejected'), { importing: true }));
    assert.deepEqual(store.load(), sample('New'));
  } finally {
    fs.unlinkSync(backups);
    fs.renameSync(path.join(folder, 'Old'), backups);
  }
  store.save(sample('Resumed'));
  assert.deepEqual(store.load(), sample('Resumed'));
});

test('retention rotates daily and pre-import snapshots separately and keeps user files', (t) => {
  const folder = tempFolder(t);
  const backups = path.join(folder, 'Backups');
  let day = 1;
  const store = openStore(folder, () => new Date(2026, 0, day, 12));
  store.load();
  store.save(sample('First'));
  store.exportBackup(path.join(backups, 'daily-personal.json'));
  for (day = 2; day <= 10; day++) {
    store.save(sample(String(day)), { importing: true });
  }
  store.save(sample('Before closing'));
  store.save(sample('Last'));
  store.close();
  const names = fs.readdirSync(backups);
  assert.equal(names.filter((name) => name.startsWith('before-import-')).length, 7);
  assert.equal(names.length, 15);
  assert.deepEqual(readBackup(path.join(backups, 'daily-personal.json')), sample('First'));
  assert.deepEqual(readBackup(path.join(backups, 'daily-2026-01-10.json')), sample('10'));
  assert.deepEqual(readBackup(path.join(backups, 'daily-2026-01-11.json')), sample('Last'));
});

test('a stale connection cannot overwrite a newer revision', (t) => {
  const folder = tempFolder(t, () => {
    a.close();
    b.close();
  });
  const a = openStore(folder);
  const b = openStore(folder);
  a.load();
  b.load();
  a.save(sample('Latest'));
  assert.throws(() => b.save(sample('Stale')), /another window/);
  assert.deepEqual(b.load(), sample('Latest'));
  b.save(sample('Another edit'));
  assert.deepEqual(a.load(), sample('Another edit'));
});
