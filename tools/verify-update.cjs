'use strict';

// Verify the actual output files with the public key shipped in Folio.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { files, verifyManifest } = require('../updater.cjs');
const { version } = require('../package.json');

async function verifyRelease() {
  const dist = path.join(__dirname, '..', 'dist');
  const envelope = JSON.parse(fs.readFileSync(path.join(dist, 'Folio-update.json'), 'utf8'));
  for (const name of Object.values(files)) {
    const { size, sha256 } = verifyManifest(envelope, version, name);
    const file = path.join(dist, name);
    assert.equal(fs.statSync(file).size, size);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    assert.equal(hash.digest('hex'), sha256);
    console.log('Verified Folio', version, name, sha256);
  }
}
verifyRelease().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
