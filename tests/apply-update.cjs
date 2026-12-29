'use strict';

// Only run with the install in the disposable runner's temporary directory.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { installMac, installWindows } = require('../installer.cjs');
const { version } = require('../package.json');

async function exercise() {
  assert.equal(process.env.FOLIO_RUNNER, 'github-hosted');
  const work = path.dirname(process.env.FOLIO_TEST_DIR);
  const signal = new AbortController().signal;
  if (process.platform === 'win32') {
    const setup = path.resolve('dist/Folio-Windows-x64-Setup.exe');
    const binary = path.join(work, 'Folio test', 'Folio.exe');
    assert.ok(fs.existsSync(binary));
    assert.equal(await installWindows(setup, binary, signal), 'windows');
    // Setup is detached. Our parent checks that Setup starts the updated app.
    return;
  }
  assert.equal(process.platform, 'darwin');
  const zip = path.resolve('dist/Folio-Mac-Universal.zip');
  const binary = path.join(work, 'Folio.app', 'Contents', 'MacOS', 'Folio');
  const first = fs.statSync(binary).ino;
  const trash = async (previous) => fs.renameSync(previous, path.join(work, 'Previous.app'));
  await assert.rejects(
    installMac(zip, version, binary, signal, {
      trash,
      relaunch: () => {
        throw new Error('Simulated restart error');
      },
    }),
    /Could not replace/
  );
  assert.equal(fs.statSync(binary).ino, first, 'rollback restored the previous app');
  let requested;
  assert.equal(
    await installMac(zip, version, binary, signal, {
      trash,
      relaunch: (target) => {
        requested = target;
      },
    }),
    'mac'
  );
  assert.equal(requested, binary);
  assert.notEqual(fs.statSync(binary).ino, first);
  assert.ok(fs.existsSync(path.join(work, 'Previous.app')));
}
exercise().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
