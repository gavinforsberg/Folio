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
const { FolioError, check, validate, decode, checkSize, MAX_BYTES } = require('./validation.cjs');

// Version 1 fixes the algorithm and resource limits. Never accept KDF parameters from a backup.
const MAGIC = Buffer.from('FOLIO\x00\x01\x00', 'binary');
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
  check(
    buffer.length > HEADER + TAG && buffer.subarray(0, MAGIC.length).equals(MAGIC),
    'Expected an encrypted Folio file. The file may be damaged.'
  );
  return buffer.subarray(MAGIC.length, PREFIX);
}

function seal(value, session, purpose = 'library') {
  const plain = Buffer.from(JSON.stringify(value));
  try {
    checkSize(plain.length - OVERHEAD);
    const iv = randomBytes(NONCE);
    const header = Buffer.concat([MAGIC, session.salt, iv]);
    const cipher = createCipheriv('aes-256-gcm', session.key, iv, { authTagLength: TAG });
    cipher.setAAD(Buffer.concat([header, Buffer.from(purpose)]));
    return Buffer.concat([header, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  } finally {
    plain.fill(0);
  }
}

function unseal(bytes, session, purpose = 'library') {
  check(saltOf(bytes).equals(session.salt), BAD_PASSWORD);
  const cipher = createDecipheriv('aes-256-gcm', session.key, bytes.subarray(PREFIX, HEADER), {
    authTagLength: TAG,
  });
  cipher.setAAD(Buffer.concat([bytes.subarray(0, HEADER), Buffer.from(purpose)]));
  cipher.setAuthTag(bytes.subarray(-TAG));
  const data = cipher.update(bytes.subarray(HEADER, -TAG));
  try {
    cipher.final(); // Authenticate before parsing or returning any plaintext.
    return JSON.parse(data.toString('utf8'));
  } catch {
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
  return { state, secrets };
}

function localDay(now) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function read(file, plain = false) {
  const stat = fs.lstatSync(file);
  check(stat.isFile(), 'Choose a regular file.');
  checkSize(stat.size - (plain ? 0 : HEADER + TAG + OVERHEAD));
  return fs.readFileSync(file);
}

function atomicWrite(file, bytes) {
  const temp = path.join(path.dirname(file), '.folio-' + randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600, flush: true });
    check(read(temp).equals(bytes), 'Could not verify the saved file.');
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
  let epoch = 0;
  const requireOpen = () => check(key && current, 'Unlock Folio first.');
  function assertFresh() {
    requireOpen();
    check(read(vault).equals(current), STALE);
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
  function finishMigration(session, bytes) {
    const value = unseal(bytes, session);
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
      check(token === epoch && read(vault).equals(bytes), STALE);
      const data = checked(unseal(bytes, next), true);
      current = finishRotation(next, finishMigration(next, bytes));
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

  function save(state, { secretUpdate, importing = false, secrets } = {}) {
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
    const data = checked({ state, secrets: nextSecrets });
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
  }

  function reveal(id) {
    requireOpen();
    const { state, secrets } = unseal(current, key);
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
  function finishRotation(session, bytes) {
    const value = unseal(bytes, session);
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
  function close() {
    epoch++;
    try {
      if (lastDay && key && read(vault).equals(current)) snapshot('daily', lastDay, current);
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
