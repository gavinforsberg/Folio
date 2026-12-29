'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const { FolioError, check } = require('./validation.cjs');

// Inno Setup waits for this process to finish closing the vault, then
// updates the same per-user directory and starts the new Folio executable.
async function installWindows(file, executable, signal) {
  check(
    path.basename(executable).toLowerCase() === 'folio.exe',
    'Install Folio from Windows Setup first.'
  );
  signal.throwIfAborted();
  const args = [
    '/SP-',
    '/SILENT',
    '/NORESTART',
    '/NOCLOSEAPPLICATIONS',
    '/NORESTARTAPPLICATIONS',
    '/DIR=' + path.dirname(executable),
    '/FolioUpdate=' + process.pid,
  ];
  await new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      detached: true,
      stdio: 'ignore',
      shell: false,
      cwd: path.dirname(file),
    });
    child.once('error', () =>
      reject(
        new FolioError(
          'Windows could not start the verified installer. Your current version is unchanged.'
        )
      )
    );
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
  return 'windows';
}

const invalid = 'The Mac update could not be verified. Your current version is unchanged.';
async function validateBundle(bundle, version, signal) {
  for (const relative of [
    '',
    'Contents',
    'Contents/MacOS',
    'Contents/Resources',
    'Contents/Resources/app',
  ]) {
    check(fs.lstatSync(path.join(bundle, relative)).isDirectory(), invalid);
  }
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  const binary = path.join(bundle, 'Contents', 'MacOS', 'Folio');
  const meta = path.join(bundle, 'Contents', 'Resources', 'app', 'package.json');
  for (const file of [binary, plist, meta]) check(fs.lstatSync(file).isFile(), invalid);
  fs.accessSync(binary, fs.constants.X_OK);
  const info = JSON.parse(
    (await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], { signal })).stdout
  );
  const app = JSON.parse(fs.readFileSync(meta, 'utf8'));
  check(
    info.CFBundleIdentifier === 'app.folio.knowledge' &&
      info.CFBundleExecutable === 'Folio' &&
      info.CFBundleVersion === version &&
      app.name === 'folio-knowledge' &&
      app.version === version,
    invalid
  );
}

// Expand on the same volume for renames. Never change Gatekeeper or use
// elevated privileges. If this location is read-only, keep the verified ZIP.
async function installMac(file, version, executable, signal, { relaunch, trash }) {
  const target = path.resolve(path.dirname(executable), '..', '..');
  const parent = path.dirname(target);
  signal.throwIfAborted();
  if (
    path.basename(target) !== 'Folio.app' ||
    executable !== path.join(target, 'Contents', 'MacOS', 'Folio') ||
    !fs.lstatSync(target).isDirectory() ||
    target.includes('/AppTranslocation/')
  )
    return 'manual';
  let stage;
  try {
    stage = fs.mkdtempSync(path.join(parent, '.folio-update-'));
  } catch (error) {
    if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) return 'manual';
    throw error;
  }
  const next = path.join(stage, 'Folio.app');
  const previous = path.join(stage, 'Previous.app');
  let moved = false;
  try {
    await run('/usr/bin/ditto', ['-x', '-k', file, stage], { signal, timeout: 120000 });
    await validateBundle(next, version, signal);
    signal.throwIfAborted();
    // Keep the old bundle until the replacement is in place and relaunch is scheduled.
    try {
      fs.renameSync(target, previous);
    } catch (error) {
      if (['EACCES', 'EPERM', 'EROFS'].includes(error.code)) return 'manual';
      throw error;
    }
    moved = true;
    let placed = false;
    try {
      fs.renameSync(next, target);
      placed = true;
      relaunch(executable);
    } catch (error) {
      if (placed) fs.renameSync(target, next);
      fs.renameSync(previous, target);
      moved = false;
      throw error;
    }
    // The old app remains recoverable. A cleanup failure must never undo a successful install.
    try {
      await trash(previous);
      fs.rmdirSync(stage);
    } catch {
      /* keep the previous app */
    }
    return 'mac';
  } catch (error) {
    if (signal.aborted) throw error;
    if (moved) throw new FolioError('Could not restore Folio. The previous app is in ' + stage + '.');
    if (error instanceof FolioError) throw error;
    throw new FolioError('Could not replace the Mac app. Check free space and folder permissions.');
  } finally {
    if (!moved) {
      try {
        fs.rmSync(stage, { recursive: true, force: true });
      } catch {
        /* temporary extraction only */
      }
    }
  }
}

module.exports = { installWindows, installMac };
