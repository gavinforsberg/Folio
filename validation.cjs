'use strict';

const MAX_BYTES = 32 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
const MAX_FILES = 100 * 1024 * 1024;
const DOCUMENT_TYPES = [
  'unifi',
  'unf',
  'ubk',
  'cfg',
  'conf',
  'config',
  'ini',
  'yaml',
  'yml',
  'toml',
  'properties',
  'ovpn',
  'rsc',
  'backup',
  'bak',
  'bin',
  'zip',
  'tar',
  'gz',
  'tgz',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'rtf',
  'odt',
  'ods',
  'odp',
  'pages',
  'numbers',
  'key',
  'epub',
  'txt',
  'md',
  'csv',
  'tsv',
  'log',
  'json',
  'xml',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'heic',
  'tif',
  'tiff',
  'bmp',
];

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

// Only portable basenames cross the process boundary or enter the vault.
function checkFile(file) {
  check(
    record(file, ['id', 'name', 'size']) &&
      string(file.id) &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(file.id) &&
      label(file.name) &&
      file.name.isWellFormed() &&
      Buffer.byteLength(file.name) <= 255 &&
      !/^[. ]|[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *\./i.test(
        file.name
      ),
    'Choose a file with a valid name for both Windows and macOS.'
  );
  check(
    file.name.includes('.') && DOCUMENT_TYPES.includes(file.name.split('.').at(-1).toLowerCase()),
    'Choose a supported document, image, configuration file or backup.'
  );
  check(
    Number.isSafeInteger(file.size) && file.size >= 0 && file.size <= MAX_FILE,
    'Each attachment can be up to 25 MiB.'
  );
}

// Duplicate records can refer to the same immutable file. Store its bytes only once.
function attachmentIndex(items) {
  const index = new Map();
  let bytes = 0;
  for (const item of items) {
    if (!Object.hasOwn(item, 'attachments')) continue;
    check(Array.isArray(item.attachments), 'Invalid attachment list.');
    const seen = new Set();
    for (const file of item.attachments) {
      checkFile(file);
      const other = index.get(file.id);
      check(
        !seen.has(file.id) && (!other || (other.name === file.name && other.size === file.size)),
        'Duplicate or conflicting attachment details.'
      );
      seen.add(file.id);
      if (!other) {
        index.set(file.id, file);
        bytes += file.size;
        check(
          bytes <= MAX_FILES,
          'Attachments can total up to 100 MiB across the library, including trash.'
        );
      }
    }
  }
  return index;
}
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
      record(item, [
        ...itemKeys,
        ...(covered ? ['cover'] : []),
        ...(item != null && Object.hasOwn(item, 'attachments') ? ['attachments'] : []),
        ...(item?.type === 'credential' ? ['username', 'url'] : []),
      ]) &&
        identifier(item.id) &&
        !ids.has(item.id) &&
        (!covered || ['alpine', 'desert', 'forest'].includes(item.cover)) &&
        ['article', 'asset', 'checklist', 'credential'].includes(item.type) &&
        (item.type !== 'credential' ||
          (string(item.username) &&
            string(item.url) &&
            (!item.url || validUrl(item.url)) &&
            !item.id.startsWith('sample-'))) &&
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
  attachmentIndex(state.items);
  check(
    state.items.every((item) => item.links.every((id) => id !== item.id && ids.has(id))),
    'An item links to itself or to an item missing from this library.'
  );
  return state;
}

function checkSize(bytes) {
  check(bytes <= MAX_BYTES, 'Library text and metadata can be up to 32 MiB, excluding attached files.');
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

function validUrl(value) {
  try {
    const url = new URL(value);
    return (
      value.length <= 4096 &&
      ['https:', 'http:'].includes(url.protocol) &&
      url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}
module.exports = {
  FolioError,
  check,
  validate,
  decode,
  checkSize,
  MAX_BYTES,
  validUrl,
  MAX_FILES,
  DOCUMENT_TYPES,
  checkFile,
  attachmentIndex,
};
