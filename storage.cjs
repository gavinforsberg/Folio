'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { promisify } = require('node:util');
const {
  randomBytes,
  randomUUID,
  scrypt,
  createCipheriv,
  createDecipheriv,
  timingSafeEqual,
  createHash,
} = require('node:crypto');
const {
  FolioError,
  check,
  validate,
  decode,
  checkSize,
  MAX_BYTES,
  MAX_FILES,
  checkFile,
  attachmentIndex,
} = require('./validation.cjs');

// Both versions use the same fixed algorithm and KDF parameters. Version 2
// appends binary attachments inside the authenticated, encrypted payload.
const MAGIC = Buffer.from('FOLIO\x00\x01\x00', 'binary');
const BUNDLE = Buffer.from('FOLIO\x00\x02\x00', 'binary');
const SALT = 16,
  NONCE = 12,
  TAG = 16;
const PREFIX = MAGIC.length + SALT;
const HEADER = PREFIX + NONCE;
const KEEP = 7;
// A full 32 MiB legacy library still needs room for the container and journal.
const OVERHEAD = 64 * 1024;
const MANAGED =
  /^(daily-\d{4}-\d\d-\d\d|before-import-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z)\.(json|folio)$/;
const BAD_PASSWORD = 'Incorrect password or damaged Folio file.';
const STALE = 'The library changed in another window. Reopen Folio before saving.';
const derive = promisify(scrypt);

function passwordCheck(password, creating = false) {
  check(
    typeof password === 'string' &&
      password.length > 0 &&
      password.length <= 1024 &&
      password.isWellFormed(),
    'Enter a valid master password of up to 1,024 characters.'
  );
  if (creating)
    check(
      [...password].length >= 12 && password.trim(),
      'Choose a master password of at least 12 characters.'
    );
}

async function makeKey(password, salt = randomBytes(SALT)) {
  passwordCheck(password);
  const key = await derive(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
  return { key, salt: Buffer.from(salt) };
}

function saltOf(buffer) {
  const magic = buffer.subarray(0, MAGIC.length);
  check(
    buffer.length >= HEADER + TAG && (magic.equals(MAGIC) || magic.equals(BUNDLE)),
    'Expected an encrypted Folio file. The file may be damaged.'
  );
  return buffer.subarray(MAGIC.length, PREFIX);
}

function encrypt(parts, session, purpose, magic = MAGIC) {
  const iv = randomBytes(NONCE);
  const header = Buffer.concat([magic, session.salt, iv]);
  const cipher = createCipheriv('aes-256-gcm', session.key, iv, { authTagLength: TAG });
  cipher.setAAD(Buffer.concat([header, Buffer.from(purpose)]));
  return Buffer.concat([
    header,
    ...parts.map((part) => cipher.update(part)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

function seal(value, session, purpose = 'library') {
  const { files, ...metadata } = value;
  const plain = Buffer.from(JSON.stringify(metadata));
  try {
    checkSize(plain.length - OVERHEAD);
    if (!files?.size) return encrypt([plain], session, purpose);
    // A 4-byte JSON length, the metadata, then each file in first-reference order.
    // No base64 expansion or additional plaintext files on disk.
    const length = Buffer.alloc(4);
    length.writeUInt32BE(plain.length);
    return encrypt([length, plain, ...files.values()], session, purpose, BUNDLE);
  } finally {
    plain.fill(0);
  }
}

function decrypt(bytes, session, purpose) {
  check(saltOf(bytes).equals(session.salt), BAD_PASSWORD);
  const cipher = createDecipheriv('aes-256-gcm', session.key, bytes.subarray(PREFIX, HEADER), {
    authTagLength: TAG,
  });
  cipher.setAAD(Buffer.concat([bytes.subarray(0, HEADER), Buffer.from(purpose)]));
  cipher.setAuthTag(bytes.subarray(-TAG));
  const data = cipher.update(bytes.subarray(HEADER, -TAG));
  try {
    cipher.final(); // Authenticate before parsing or returning any plaintext.
    return data;
  } catch {
    data.fill(0);
    throw new FolioError(BAD_PASSWORD);
  }
}

// Pass a file ID for a single preview, or null for metadata-only lookups.
// Always authenticate the entire container before reading any of it.
function unseal(bytes, session, purpose = 'library', requestedFile = undefined) {
  const data = decrypt(bytes, session, purpose);
  try {
    const bundled = bytes.subarray(0, MAGIC.length).equals(BUNDLE);
    const start = bundled ? 4 : 0;
    let offset = bundled ? start + data.readUInt32BE() : data.length;
    checkSize(offset - start - OVERHEAD);
    check(offset <= data.length, BAD_PASSWORD);
    const value = JSON.parse(data.toString('utf8', start, offset));
    if (bundled) {
      validate(value.state);
      value.files = new Map();
      for (const { id, size } of attachmentIndex(value.state.items).values()) {
        check(offset + size <= data.length, 'An attachment is incomplete.');
        if (requestedFile === undefined || requestedFile === id)
          value.files.set(id, Buffer.from(data.subarray(offset, offset + size)));
        offset += size;
      }
      check(offset === data.length, 'Invalid attachment data.');
    }
    return value;
  } catch (error) {
    if (error instanceof FolioError) throw error;
    throw new FolioError(BAD_PASSWORD);
  } finally {
    data.fill(0);
  }
}

// Only the metadata portion of this structure is returned to the ordinary renderer.
function checked(payload, allowEmpty = false) {
  const { state, secrets } = payload ?? {};
  check(secrets && typeof secrets === 'object' && !Array.isArray(secrets), 'Invalid credential data.');
  if (!allowEmpty || state !== null) validate(state);
  const ids = (state?.items || []).filter((i) => i.type === 'credential').map((i) => i.id);
  check(
    ids.length === Object.keys(secrets).length &&
      ids.every(
        (id) => Object.hasOwn(secrets, id) && typeof secrets[id] === 'string' && secrets[id].length > 0
      ),
    'A credential is missing its password. Enter the password and try again.'
  );
  const index = attachmentIndex(state?.items || []);
  const files = payload.files ?? new Map();
  check(files instanceof Map && files.size === index.size, 'An attachment is missing or invalid.');
  const ordered = new Map();
  for (const { id, size } of index.values()) {
    const bytes = files.get(id);
    check(Buffer.isBuffer(bytes) && bytes.length === size, 'An attachment is incomplete.');
    ordered.set(id, bytes);
  }
  return ordered.size ? { state, secrets, files: ordered } : { state, secrets };
}

function localDay(now) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function read(file, plain = false) {
  const stat = fs.lstatSync(file);
  check(stat.isFile(), 'Choose a regular file.');
  if (plain) checkSize(stat.size);
  else
    check(
      stat.size <= MAX_BYTES + HEADER + TAG + OVERHEAD + 4 + MAX_FILES,
      'This Folio file is too large.'
    );
  return fs.readFileSync(file);
}

// Verify large snapshots one chunk at a time instead of loading a second copy.
function matches(file, bytes) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size !== bytes.length) return false;
  const chunk = Buffer.alloc(Math.min(1024 * 1024, bytes.length));
  const fd = fs.openSync(file, 'r');
  try {
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, chunk, 0, Math.min(chunk.length, bytes.length - offset));
      if (!count || !chunk.subarray(0, count).equals(bytes.subarray(offset, offset + count)))
        return false;
      offset += count;
    }
    return fs.fstatSync(fd).size === offset;
  } finally {
    chunk.fill(0);
    fs.closeSync(fd);
  }
}

function atomicWrite(file, bytes) {
  const temp = path.join(path.dirname(file), '.folio-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
    check(matches(temp, bytes), 'Could not verify the saved file.');
    fs.renameSync(temp, file);
  } finally {
    try {
      fs.unlinkSync(temp);
    } catch {
      /* already replaced */
    }
  }
}

function oldBackup(file) {
  return checked({ state: decode(read(file, true).toString('utf8')), secrets: {} });
}

function oldLibrary(file) {
  check(fs.lstatSync(file).isFile(), 'The previous database is not a regular file.');
  for (const suffix of ['-wal', '-journal', '-shm']) {
    check(
      !fs.existsSync(file + suffix),
      'Close the previous Folio version and reopen it once to finish pending database writes before upgrading.'
    );
  }
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    const row = db.prepare('SELECT document FROM library WHERE id=1').get();
    return checked({ state: row ? decode(row.document) : null, secrets: {} }, true);
  } finally {
    db.close();
  }
}

function fingerprint(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function openStore(folder, clock = () => new Date()) {
  const backups = path.join(folder, 'Backups');
  const vault = path.join(folder, 'folio.vault');
  const legacy = path.join(folder, 'folio.sqlite3');
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  let key, current, lastDay;
  // Selected files stay encrypted in memory while editing. Only IDs, sizes
  // and basenames go to the editor, even during the auto-lock draft handoff.
  const staged = new Map();
  let epoch = 0;
  const requireOpen = () => check(key && current, 'Unlock Folio first.');
  function assertFresh() {
    requireOpen();
    check(matches(vault, current), STALE);
  }
  function managed(ext) {
    if (!fs.existsSync(backups)) return [];
    check(fs.lstatSync(backups).isDirectory(), 'Check the Backups folder before continuing.');
    return fs
      .readdirSync(backups)
      .filter((n) => MANAGED.test(n) && n.endsWith(ext))
      .sort();
  }
  function status() {
    if (key) return 'open';
    if (fs.existsSync(vault)) return 'locked';
    if (fs.existsSync(legacy) || managed('.json').length) return 'legacy';
    return managed('.folio').length ? 'recovery' : 'new';
  }
  function snapshot(kind, name, bytes) {
    fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
    const file = kind + '-' + name + '.folio';
    const previous = managed('.folio')
      .filter((n) => n.startsWith(kind + '-') && n !== file)
      .reverse();
    atomicWrite(path.join(backups, file), bytes);
    for (const n of previous.slice(KEEP - 1)) {
      try {
        fs.unlinkSync(path.join(backups, n));
      } catch {
        /* Retry next rotation. */
      }
    }
  }

  // A pending migration list is authenticated inside the vault. Only the exact old files
  // verified at setup can be removed, even if power was lost between the two phases.
  function finishMigration(session, bytes, value = unseal(bytes, session)) {
    if (!value.pending) return bytes;
    for (const { name, hash } of value.pending) {
      check(
        name === 'folio.sqlite3' || (MANAGED.test(name) && name.endsWith('.json')),
        'Invalid migration record.'
      );
      const file = name === 'folio.sqlite3' ? legacy : path.join(backups, name);
      if (!fs.existsSync(file)) continue;
      check(
        fs.lstatSync(file).isFile() && fingerprint(file) === hash,
        'The previous library changed during migration. Keep both copies and check the data folder.'
      );
      if (name !== 'folio.sqlite3') {
        const target = file.replace(/\.json$/, '.folio');
        const original = oldBackup(file);
        if (!fs.existsSync(target)) atomicWrite(target, seal(original, session));
        check(
          JSON.stringify(unseal(read(target), session)) === JSON.stringify(original),
          'A recovery copy already exists with different contents.'
        );
      } else {
        check(
          JSON.stringify(oldLibrary(file).state) === JSON.stringify(value.state),
          'Could not verify the previous library.'
        );
      }
      fs.unlinkSync(file);
    }
    const finalBytes = seal(checked(value, true), session);
    atomicWrite(vault, finalBytes);
    return finalBytes;
  }

  async function setup(password) {
    check(['legacy', 'new', 'recovery'].includes(status()), 'A master password already exists.');
    passwordCheck(password, true);
    const token = ++epoch;
    const next = await makeKey(password);
    try {
      check(token === epoch && !fs.existsSync(vault), STALE);
      const pending = [];
      for (const name of managed('.json')) {
        const file = path.join(backups, name);
        oldBackup(file); // Abort before making changes on malformed or ambiguous legacy inputs.
        pending.push({ name, hash: fingerprint(file) });
      }
      let payload = { state: null, secrets: {} };
      if (fs.existsSync(legacy)) {
        payload = oldLibrary(legacy);
        pending.push({ name: 'folio.sqlite3', hash: fingerprint(legacy) });
      }
      const bytes = seal(pending.length ? { ...payload, pending } : payload, next);
      checked(unseal(bytes, next), true);
      // Never overwrite the last surviving snapshots if the vault has been lost.
      const orphaned = managed('.folio');
      if (orphaned.length) {
        const preserved = path.join(backups, 'Previous-' + randomUUID());
        fs.mkdirSync(preserved, { mode: 0o700 });
        for (const name of orphaned) {
          fs.renameSync(path.join(backups, name), path.join(preserved, name));
        }
      }
      atomicWrite(vault, bytes);
      current = finishMigration(next, read(vault));
      key = next;
      return payload.state;
    } finally {
      if (key !== next) next.key.fill(0);
    }
  }
  async function unlock(password) {
    check(status() === 'locked', 'No locked vault found.');
    const token = ++epoch;
    const bytes = read(vault);
    const next = await makeKey(password, saltOf(bytes));
    try {
      check(token === epoch && matches(vault, bytes), STALE);
      const payload = unseal(bytes, next);
      const data = checked(payload, true);
      current = payload.pending
        ? finishMigration(next, bytes, payload)
        : finishRotation(next, bytes, payload);
      key = next;
      return data.state;
    } finally {
      if (key !== next) next.key.fill(0);
    }
  }
  function load() {
    requireOpen();
    const bytes = read(vault);
    const value = checked(unseal(bytes, key), true);
    current = bytes;
    return value.state;
  }

  function stageAttachments(paths, keep = []) {
    requireOpen();
    const retained = new Set(keep);
    const selected = paths.map((file) => {
      const stat = fs.lstatSync(file);
      check(stat.isFile(), 'Choose regular files, without shortcuts or symbolic links.');
      const info = { id: randomUUID(), name: path.basename(file), size: stat.size };
      checkFile(info);
      return { file, info };
    });
    const pending = [...staged.values()].filter(({ info }) => retained.has(info.id));
    attachmentIndex([{ attachments: [...pending, ...selected].map(({ info }) => info) }]);
    const additions = selected.map(({ file, info }) => {
      const fd = fs.openSync(file, 'r');
      const bytes = Buffer.alloc(info.size);
      try {
        let offset = 0;
        while (offset < bytes.length) {
          const n = fs.readSync(fd, bytes, offset, bytes.length - offset);
          check(n > 0, 'A selected file changed. Choose it again.');
          offset += n;
        }
        check(fs.fstatSync(fd).size === info.size, 'A selected file changed. Choose it again.');
        return { info, encrypted: encrypt([bytes], key, 'attachment:' + info.id) };
      } finally {
        bytes.fill(0);
        fs.closeSync(fd);
      }
    });
    staged.clear();
    for (const entry of [...pending, ...additions]) staged.set(entry.info.id, entry);
    return additions.map(({ info }) => ({ ...info }));
  }
  function attachment(itemId, fileId, metadataOnly = false) {
    requireOpen();
    const { state, files } = unseal(current, key, 'library', metadataOnly ? null : fileId);
    const item = state?.items.find((item) => item.id === itemId && !item.deletedAt);
    const info = item?.attachments?.find((file) => file.id === fileId);
    check(info && (metadataOnly || files?.has(fileId)), 'Choose an attachment on an active record.');
    if (metadataOnly) return info;
    return { ...info, bytes: files.get(fileId) };
  }
  function exportAttachment(itemId, fileId, destination) {
    const file = attachment(itemId, fileId);
    try {
      checkFile({ id: file.id, size: file.size, name: path.basename(destination) });
      check(
        path.extname(file.name).toLowerCase() === path.extname(destination).toLowerCase(),
        'Keep the original attachment extension.'
      );
      const relative = path.relative(
        fs.realpathSync(folder),
        fs.realpathSync(path.dirname(destination))
      );
      check(
        relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative),
        'Choose a location outside the Folio data folder.'
      );
      atomicWrite(destination, file.bytes);
    } finally {
      file.bytes.fill(0);
    }
  }
  function save(state, { secretUpdate, importing = false, secrets, files } = {}) {
    assertFresh();
    validate(state);
    const previous = unseal(current, key);
    const source = importing ? (secrets ?? {}) : previous.secrets;
    const nextSecrets = Object.create(null);
    for (const item of state.items) {
      if (item.type !== 'credential') continue;
      if (secretUpdate && secretUpdate.id === item.id) nextSecrets[item.id] = secretUpdate.password;
      else if (Object.hasOwn(source, item.id)) nextSecrets[item.id] = source[item.id];
    }
    if (secretUpdate) check(Object.hasOwn(nextSecrets, secretUpdate.id), 'Select a credential first.');
    const sourceFiles = importing ? files : previous.files;
    const originals = attachmentIndex(importing ? state.items : previous.state?.items || []);
    const nextFiles = new Map();
    for (const info of attachmentIndex(state.items).values()) {
      const pending = !importing && staged.get(info.id);
      const original = pending?.info ?? originals.get(info.id);
      check(
        original?.name === info.name && original.size === info.size,
        'Choose the missing attachment again before saving.'
      );
      nextFiles.set(
        info.id,
        pending ? decrypt(pending.encrypted, key, 'attachment:' + info.id) : sourceFiles?.get(info.id)
      );
    }
    const data = checked({ state, secrets: nextSecrets, files: nextFiles });
    checkSize(
      Buffer.byteLength(JSON.stringify(state)) + Buffer.byteLength(JSON.stringify(nextSecrets)) - 2
    );
    const next = seal(data, key);
    const now = clock(),
      day = localDay(now);
    if (importing && previous.state)
      snapshot('before-import', now.toISOString().replaceAll(':', '-'), current);
    if (day !== lastDay) snapshot('daily', day, next);
    atomicWrite(vault, next);
    current = next;
    lastDay = day;
    staged.clear();
  }

  function reveal(id) {
    requireOpen();
    const { state, secrets } = unseal(current, key, 'library', null);
    check(
      state?.items.some((i) => i.type === 'credential' && i.id === id && !i.deletedAt) &&
        Object.hasOwn(secrets, id),
      'Choose an active credential.'
    );
    return secrets[id];
  }
  function exportBackup(file) {
    assertFresh();
    check(/\.folio$/i.test(file), 'Choose a filename ending in .folio.');
    check(
      !MANAGED.test(path.basename(file)) || path.resolve(path.dirname(file)) !== path.resolve(backups),
      'Choose a different name from the automatic backups.'
    );
    atomicWrite(file, seal(checked(unseal(current, key)), key));
  }
  async function readBackup(file, password) {
    requireOpen();
    if (/\.json$/i.test(file)) return oldBackup(file);
    check(/\.folio$/i.test(file), 'Choose an encrypted .folio backup or a legacy JSON file.');
    const bytes = read(file);
    if (!password && saltOf(bytes).equals(key.salt)) return checked(unseal(bytes, key));
    check(password, 'Enter the password that was used to export this backup.');
    const token = epoch;
    const source = await makeKey(password, saltOf(bytes));
    try {
      check(token === epoch && key, 'Unlock Folio first.');
      return checked(unseal(bytes, source));
    } finally {
      source.key.fill(0);
    }
  }

  // Stage new encrypted recovery files first. Commit the new vault once, then finish
  // the renames. Unlock can finish an interrupted rotation using only the new password.
  function finishRotation(session, bytes, value = unseal(bytes, session)) {
    if (!value.rotation) return bytes;
    for (const { name, staged, digest } of value.rotation) {
      check(
        MANAGED.test(name) && name.endsWith('.folio') && /^\.rotate-[0-9a-f-]{36}\.tmp$/.test(staged),
        'Invalid recovery file list.'
      );
      const target = path.join(backups, name),
        temp = path.join(backups, staged);
      const candidate = fs.existsSync(temp) ? temp : target;
      check(
        fingerprint(candidate) === digest,
        'Check the Backups folder to finish changing your password.'
      );
      checked(unseal(read(candidate), session));
      if (candidate === temp) fs.renameSync(temp, target);
    }
    const final = seal(checked(value, true), session);
    atomicWrite(vault, final);
    return final;
  }
  async function changePassword(oldPassword, nextPassword) {
    assertFresh();
    const token = epoch;
    passwordCheck(nextPassword, true);
    const old = await makeKey(oldPassword, key.salt);
    try {
      check(
        token === epoch && key && timingSafeEqual(key.key, old.key),
        'Current master password is incorrect.'
      );
    } finally {
      old.key.fill(0);
    }
    check(nextPassword !== oldPassword, 'Use a different new master password.');
    const next = await makeKey(nextPassword);
    const rotation = [];
    let committed = false;
    try {
      check(token === epoch, 'Unlock Folio first.');
      assertFresh();
      for (const name of managed('.folio')) {
        const data = checked(unseal(read(path.join(backups, name)), key));
        const staged = '.rotate-' + randomUUID() + '.tmp',
          file = path.join(backups, staged);
        atomicWrite(file, seal(data, next));
        rotation.push({ name, staged, digest: fingerprint(file) });
      }
      const bytes = seal({ ...checked(unseal(current, key), true), rotation }, next);
      checked(unseal(bytes, next), true);
      atomicWrite(vault, bytes);
      committed = true;
      key.key.fill(0);
      key = next;
      current = bytes;
      try {
        current = finishRotation(next, bytes);
      } catch {
        lastDay = null;
        close();
        throw new FolioError(
          'Password changed. Reopen Folio with your new password to finish updating recovery copies.'
        );
      }
    } finally {
      if (!committed) {
        next.key.fill(0);
        for (const { staged } of rotation) {
          try {
            fs.unlinkSync(path.join(backups, staged));
          } catch {
            /* encrypted staging file only */
          }
        }
      }
    }
  }
  function close(keepDraft = false) {
    epoch++;
    if (!keepDraft) staged.clear();
    try {
      if (lastDay && key && matches(vault, current)) snapshot('daily', lastDay, current);
    } finally {
      key?.key.fill(0);
      key = current = lastDay = null;
    }
  }
  return {
    status,
    setup,
    unlock,
    load,
    save,
    stageAttachments,
    discardAttachments: () => staged.clear(),
    attachment,
    exportAttachment,
    close,
    exportBackup,
    readBackup,
    reveal,
    changePassword,
    sealDraft(draft) {
      requireOpen();
      return seal(draft, key, 'draft');
    },
    openDraft(bytes) {
      requireOpen();
      return unseal(bytes, key, 'draft');
    },
  };
}

module.exports = { FolioError, openStore, validate };
