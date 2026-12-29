'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, createHash, sign } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { runUpdate, isNewer, files, cleanDownloads } = require('../updater.cjs');
const { installMac, installWindows } = require('../installer.cjs');

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const repo = 'gavinforsberg/Folio';
const api = 'https://api.github.com/repos/' + repo + '/releases/latest';
const download = 'https://github.com/' + repo + '/releases/download/v1.10.0/';
const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/test';
const sha = (data) => createHash('sha256').update(data).digest('hex');

function scenario(t, platform = 'win32', alter = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'folio-update-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const samples = { win32: Buffer.from('windows sample'), darwin: Buffer.from('apple sample') };
  const record = {
    repo,
    version: '1.10.0',
    assets: Object.entries(files).map(([p, name]) => ({
      name,
      size: samples[p].length,
      sha256: sha(samples[p]),
    })),
  };
  alter(record);
  const payload = Buffer.from(JSON.stringify(record));
  const envelope = Buffer.from(
    JSON.stringify({
      payload: payload.toString('base64'),
      signature: sign('sha256', payload, keys.privateKey).toString('base64'),
    })
  );
  function entry(name, buffer) {
    return {
      name,
      browser_download_url: download + name,
      size: buffer.length,
      state: 'uploaded',
      digest: 'sha256:' + sha(buffer),
    };
  }
  const release = {
    draft: false,
    prerelease: false,
    tag_name: 'v1.10.0',
    assets: [
      entry('Folio-update.json', envelope),
      entry(files.win32, samples.win32),
      entry(files.darwin, samples.darwin),
    ],
  };
  const controller = new AbortController();
  const calls = [],
    progress = [],
    installs = [];
  const state = {
    release,
    bytes: samples[platform],
    location: cdn,
    controller,
    calls,
    installs,
    progress,
    root,
  };
  const options = {
    installed: '1.9.7',
    platform,
    signal: controller.signal,
    root,
    key: keys.publicKey,
    progress: (value) => progress.push(value),
    fetcher: async (url, init) => {
      calls.push(url);
      assert.equal(init.redirect, 'manual');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.headers.Authorization, undefined);
      if (url === api) return Response.json(release);
      if (url === download + 'Folio-update.json') return new Response(envelope);
      if (url === download + files[platform])
        return new Response(null, { status: 302, headers: { location: state.location } });
      if (url === cdn) return new Response(state.bytes);
      throw new Error('Unexpected URL');
    },
    install: async (file, version) => {
      installs.push([path.basename(file), version, fs.readFileSync(file)]);
      return platform === 'win32' ? 'windows' : 'mac';
    },
  };
  return Object.assign(state, { options, run: () => runUpdate(options) });
}

test('stable versions compare numerically and never downgrade', () => {
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('1.9.10', '2.0.0'), false);
  assert.equal(isNewer('1.10.0', '1.10.0'), false);
  for (const value of ['../2.0.0', '01.1.1', '2.0.0-beta', 'v2.0.0', '2.0.0?', '2.0'])
    assert.throws(() => isNewer(value, '1.3.0'));
});

for (const platform of ['win32', 'darwin']) {
  test(
    platform + ' downloads only the matching signed asset before starting the installer',
    async (t) => {
      const s = scenario(t, platform);
      const result = await s.run();
      assert.equal(result.status, platform === 'win32' ? 'windows' : 'mac');
      assert.deepEqual(s.calls, [api, download + 'Folio-update.json', download + files[platform], cdn]);
      assert.deepEqual(s.installs, [[files[platform], '1.10.0', s.bytes]]);
      assert.deepEqual(
        s.progress.map((p) => p.stage),
        ['check', 'download', 'verify', 'install']
      );
      cleanDownloads(s.root);
      assert.deepEqual(fs.readdirSync(s.root), []);
    }
  );
}

test('current or newer local versions make only one request, development runs cannot install', async (t) => {
  for (const version of ['1.10.0', '1.10.1']) {
    const s = scenario(t);
    s.options.installed = version;
    assert.equal((await s.run()).status, 'current');
    assert.deepEqual(s.calls, [api]);
  }
  const s = scenario(t);
  s.options.install = null;
  assert.equal((await s.run()).status, 'development');
  assert.equal(s.calls.length, 2);
});

test('rejects incomplete releases, incorrect source, missing signatures and foreign signing keys', async (t) => {
  for (const change of [
    (s) => (s.release.draft = true),
    (s) => (s.release.prerelease = true),
    (s) => s.release.assets.shift(),
    (s) => s.release.assets.push(s.release.assets[1]),
    (s) => (s.release.assets[1].state = 'open'),
    (s) => (s.release.assets[1].browser_download_url = 'https://example.org'),
    (s) => (s.release.assets[0].digest = 'sha256:' + 'a'.repeat(64)),
    (s) => s.release.assets[1].size++,
    (s) => (s.options.key = undefined),
  ]) {
    const s = scenario(t);
    change(s);
    await assert.rejects(s.run());
    assert.deepEqual(s.installs, []);
    assert.ok(s.calls.length <= 2);
  }
  for (const change of [
    (data) => (data.repo = 'another/repo'),
    (data) => (data.version = '1.9.0'),
    (data) => (data.assets[0].sha256 = '0'.repeat(64)),
    (data) => (data.assets[0].size = 900000000),
  ]) {
    const s = scenario(t, 'win32', change);
    await assert.rejects(s.run());
    assert.deepEqual(s.installs, []);
  }
});

test('redirects cannot switch to insecure or unrelated destinations', async (t) => {
  for (const location of [
    'http://github.com/release',
    'https://github.com.example.org',
    'https://github.com:444/x',
    'https://user@github.com/',
    'file:///tmp/installer',
  ]) {
    const s = scenario(t);
    s.location = location;
    await assert.rejects(s.run());
    assert.equal(s.calls.length, 3);
    assert.deepEqual(s.installs, []);
    assert.deepEqual(fs.readdirSync(s.root), []);
  }
});

test('partial, oversized and changed downloads are discarded without installation', async (t) => {
  for (const change of [
    (bytes) => bytes.subarray(1),
    (bytes) => Buffer.concat([bytes, bytes]),
    (bytes) => Buffer.alloc(bytes.length),
  ]) {
    const s = scenario(t);
    s.bytes = change(s.bytes);
    await assert.rejects(s.run(), /verify/);
    assert.deepEqual(s.installs, []);
    assert.deepEqual(fs.readdirSync(s.root), []);
  }
});

test('cancellation during download or verification leaves no partial files', async (t) => {
  for (const step of ['download', 'verify']) {
    const s = scenario(t);
    s.options.progress = ({ stage }) => {
      if (stage === step) s.controller.abort();
    };
    assert.equal((await s.run()).status, 'cancelled');
    assert.deepEqual(s.installs, []);
    assert.deepEqual(fs.readdirSync(s.root), []);
  }
});

test('network errors and rate limits report actionable failures', async (t) => {
  const s = scenario(t);
  s.options.fetcher = async () => {
    throw new Error('offline');
  };
  await assert.rejects(s.run(), /internet/);
  s.options.fetcher = async () => new Response(null, { status: 403 });
  await assert.rejects(s.run(), /temporarily limited/);
  assert.deepEqual(s.installs, []);
});

test('native installation rejects development binaries and provides a Mac fallback', async () => {
  const signal = new AbortController().signal;
  await assert.rejects(installWindows('missing', 'electron.exe', signal), /Windows Setup/);
  assert.equal(
    await installMac('missing', '1.10.0', '/Applications/Other.app/Contents/MacOS/Other', signal, {}),
    'manual'
  );
});
