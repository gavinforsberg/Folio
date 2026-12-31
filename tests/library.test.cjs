const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/library.js');

test('folder directory counts active records and keeps empty folders and unfiled items', () => {
  const state = lib.starter();
  state.collections.push({ ...state.collections[0], id: 'empty', name: 'Extra' });
  state.items.push(lib.blank('asset'), lib.blank('credential', null));
  state.items[0].deletedAt = new Date().toISOString();
  const groups = lib.folderSummary(state);
  assert.equal(groups.find((g) => g.folder.id === 'empty').total, 0);
  assert.equal(groups.at(-1).total, 2);
  assert.equal(groups.at(-1).credential, 1);
  assert.equal(
    groups.reduce((n, g) => n + g.total, 0),
    state.items.length - 1
  );
  assert.equal(groups[0].article, 0);
});

test('search across folders, metadata and steps excludes trash', () => {
  const state = lib.starter();
  assert.equal(lib.find(state, 'DS923+ lab')[0].title, 'Synology NAS');
  assert.equal(lib.find(state, 'Travel ADAPTER')[0].title, 'Travel checklist');
  assert.equal(lib.find(state, 'wifi')[0].id, 'sample-network');
  state.items[0].deletedAt = new Date().toISOString();
  assert.equal(lib.find(state, 'wifi').length, 0);
});
test('filename search finds the owning record and excludes trash', () => {
  const state = lib.starter();
  const item = state.items.find((entry) => entry.id === 'sample-nas');
  item.attachments = [{ id: crypto.randomUUID(), name: 'WARRANTY receipt.pdf', size: 42 }];
  assert.deepEqual(lib.find(state, 'warranty .PDF synology'), [item]);
  item.deletedAt = new Date().toISOString();
  assert.deepEqual(lib.find(state, 'receipt.pdf'), []);
});
test('editing a sample keeps relationships and survives example removal', () => {
  const state = lib.starter();
  const [first, second] = state.items;
  lib.keepExample(state, first);
  assert.ok(lib.related(state, second).includes(first));
  lib.remove(state, new Set(state.items.filter((i) => i.id.startsWith('sample-')).map((i) => i.id)));
  assert.deepEqual(state.items, [first]);
  assert.deepEqual(first.links, []);
});
test('changing a blank document does not change other documents', () => {
  const a = lib.blank('checklist'),
    b = lib.blank('checklist');
  a.steps.push({ text: 'Restart', done: false });
  assert.equal(b.steps.length, 0);
  assert.notEqual(a.id, b.id);
});

test('credential metadata is searchable and linked assets point back to the same login', () => {
  const state = lib.starter();
  const assets = state.items.filter((i) => i.type === 'asset').slice(0, 2);
  const login = {
    ...lib.blank('credential'),
    title: 'Hosting',
    username: 'sample-admin',
    url: 'https://example.org/',
    links: assets.map((i) => i.id),
  };
  state.items.push(login);
  assert.equal(Object.hasOwn(login, 'password'), false);
  assert.deepEqual(lib.find(state, 'sample-admin'), [login]);
  assert.deepEqual(lib.find(state, 'example.org'), [login]);
  assert.deepEqual(lib.related(state, login), assets);
  assert.ok(assets.every((asset) => lib.related(state, asset).includes(login)));
  lib.keepExample(state, assets[0]);
  assert.deepEqual(lib.related(state, login), assets);
  lib.remove(state, new Set([assets[0].id]));
  assert.deepEqual(login.links, [assets[1].id]);
  assert.equal(lib.validCredentialUrl('https://user:secret@example.org/'), false);
});

test('asset form keeps legacy values and duplicates and allows custom device types', () => {
  const fields = [
    { label: 'IP Address', value: '192.0.2.1' },
    { label: 'IP address', value: '192.0.2.2' },
    { label: 'Owner', value: 'Sam' },
  ];
  const { standard, custom } = lib.assetForm(fields);
  assert.deepEqual(custom, fields.slice(1));
  assert.equal(standard.find((f) => f.id === 'ip').value, fields[0].value);
  assert.equal(fields.length, 3);
  for (const type of ['Router', 'Switch', 'Firewall', 'AP', 'NAS', 'DVR', 'UPS', 'Printer'])
    assert.ok(lib.deviceTypes.includes(type));
});
