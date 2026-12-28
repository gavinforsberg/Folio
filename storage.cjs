'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const MAX_BYTES = 32 * 1024 * 1024;
const KEEP = 7;

class FolioError extends Error {}

function check(ok, problem) {
  if (!ok) throw new FolioError(problem);
}

function record(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}

const string = (value) => typeof value === 'string';
const label = (value) => string(value) && value.trim().length > 0;
const identifier = (value) => string(value) && /^[a-z0-9_-]{1,128}$/i.test(value);
const date = (value) =>
  string(value) && /^\d{4}-\d\d-\d\d(?:T|$)/.test(value) && Number.isFinite(Date.parse(value));
const list = (value, test) => Array.isArray(value) && value.every(test);
const field = (value) => record(value, ['label', 'value']) && string(value.label) && string(value.value);
const step = (value) =>
  record(value, ['text', 'done']) && string(value.text) && typeof value.done === 'boolean';
const itemKeys = [
  'id',
  'type',
  'title',
  'collectionId',
  'body',
  'tags',
  'favorite',
  'createdAt',
  'updatedAt',
  'fields',
  'steps',
  'links',
  'deletedAt',
];
const coveredItemKeys = [...itemKeys, 'cover'];

// Enforce the same format for IPC writes, database reads and portable backups.
function validate(state) {
  check(
    record(state, ['version', 'collections', 'items']) &&
      state.version === 1 &&
      Array.isArray(state.collections) &&
      Array.isArray(state.items),
    'Expected a Folio version 1 library with collections and items.'
  );
  const collections = new Set();
  for (const c of state.collections) {
    check(
      record(c, ['id', 'name', 'color', 'icon']) &&
        identifier(c.id) &&
        !collections.has(c.id) &&
        label(c.name) &&
        string(c.color) &&
        /^#?[a-z0-9_-]{1,64}$/i.test(c.color) &&
        string(c.icon) &&
        /^[a-z0-9_-]{1,64}$/i.test(c.icon),
      'Check the collection names, icons, colors and IDs in this library.'
    );
    collections.add(c.id);
  }
  const ids = new Set();
  for (const item of state.items) {
    const covered = item != null && Object.hasOwn(item, 'cover');
    check(
      record(item, covered ? coveredItemKeys : itemKeys) &&
        identifier(item.id) &&
        !ids.has(item.id) &&
        (!covered || ['alpine', 'desert', 'forest'].includes(item.cover)) &&
        ['article', 'asset', 'checklist'].includes(item.type) &&
        label(item.title) &&
        (item.collectionId === null || item.collectionId === '' || collections.has(item.collectionId)) &&
        string(item.body) &&
        list(item.tags, string) &&
        typeof item.favorite === 'boolean' &&
        date(item.createdAt) &&
        date(item.updatedAt) &&
        (item.deletedAt === null || date(item.deletedAt)) &&
        list(item.fields, field) &&
        list(item.steps, step) &&
        list(item.links, identifier),
      'Check the items in this library for missing fields, unknown collections or duplicate IDs.'
    );
    ids.add(item.id);
  }
  check(
    state.items.every((item) => item.links.every((id) => id !== item.id && ids.has(id))),
    'An item links to itself or to an item missing from this library.'
  );
  return state;
}

function checkSize(bytes) {
  check(bytes <= MAX_BYTES, 'Folio libraries and backup files can be up to 32 MB.');
}

function decode(text) {
  let state;
  try {
    state = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new FolioError('This library contains invalid JSON. Try another backup.');
  }
  return validate(state);
}

function readBackup(file) {
  check(/\.json$/i.test(file), 'Choose a Folio JSON backup.');
  const stat = fs.statSync(file);
  check(stat.isFile(), 'Choose a regular JSON file.');
  checkSize(stat.size);
  return decode(fs.readFileSync(file, 'utf8'));
}

function writeBackup(file, text) {
  check(/\.json$/i.test(file), 'Choose a filename ending in .json.');
  const temp = path.join(path.dirname(file), '.folio-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, text, { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temp, file);
  } finally {
    try {
      fs.unlinkSync(temp);
    } catch {
      /* Already renamed or inaccessible. */
    }
  }
}

function localDay(now) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function openStore(folder, clock = () => new Date()) {
  const backups = path.join(folder, 'Backups');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(folder, 'folio.sqlite3'));
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS library (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      revision INTEGER NOT NULL,
      document TEXT NOT NULL CHECK (json_valid(document))
    ) STRICT`);
  } catch (error) {
    db.close();
    throw error;
  }

  let revision;
  let document;
  let lastDay;

  function load() {
    const row = db.prepare('SELECT revision, document FROM library WHERE id = 1').get();
    const data = row ? decode(row.document) : null;
    revision = row?.revision ?? 0;
    document = row?.document;
    return data;
  }

  function snapshot(kind, timestamp, text) {
    fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
    const name = kind + '-' + timestamp + '.json';
    writeBackup(path.join(backups, name), text);
    const pattern =
      kind === 'daily'
        ? /^daily-\d{4}-\d\d-\d\d\.json$/
        : /^before-import-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.json$/;
    const older = fs
      .readdirSync(backups)
      .filter((f) => f !== name && pattern.test(f))
      .sort()
      .reverse();
    for (const f of older.slice(KEEP - 1)) {
      try {
        fs.unlinkSync(path.join(backups, f));
      } catch {
        /* Retry on next rotation. */
      }
    }
  }

  function save(state, { importing = false } = {}) {
    check(revision !== undefined, 'Open the library before saving changes.');
    const text = JSON.stringify(validate(state));
    checkSize(Buffer.byteLength(text));
    if (text === document) return;
    const now = clock();
    const day = localDay(now);
    db.exec('BEGIN IMMEDIATE');
    try {
      const row = db.prepare('SELECT revision FROM library WHERE id = 1').get();
      check(
        (row?.revision ?? 0) === revision,
        'The library changed in another window. Reopen Folio before saving.'
      );
      if (importing && document) {
        snapshot('before-import', now.toISOString().replaceAll(':', '-'), document);
      }
      db.prepare(
        `INSERT OR REPLACE INTO library (id, revision, document)
                  VALUES (1, ?, ?)`
      ).run(revision + 1, text);
      if (day !== lastDay) snapshot('daily', day, text);
      db.exec('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
    revision++;
    lastDay = day;
    document = text;
  }

  function exportBackup(file) {
    check(document, 'Save your library before exporting a backup.');
    writeBackup(file, document);
  }

  function close() {
    try {
      if (
        lastDay &&
        db.prepare('SELECT revision FROM library WHERE id = 1').get()?.revision === revision
      ) {
        snapshot('daily', lastDay, document);
      }
    } finally {
      db.close();
    }
  }

  return { load, save, exportBackup, close };
}

module.exports = { FolioError, openStore, readBackup, validate };
