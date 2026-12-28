const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../src/library.js');

test('search across folders, metadata and steps excludes trash', () => {
  const state = lib.starter();
  assert.equal(lib.find(state, 'DS923+ lab')[0].title, 'Synology NAS');
  assert.equal(lib.find(state, 'Travel ADAPTER')[0].title, 'Travel checklist');
  assert.equal(lib.find(state, 'wifi')[0].id, 'sample-network');
  state.items[0].deletedAt = new Date().toISOString();
  assert.equal(lib.find(state, 'wifi').length, 0);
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
