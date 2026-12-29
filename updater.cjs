'use strict';

// This module runs in the main process. There are no caller-supplied URLs,
// shell commands, install directories or release channels in the renderer API.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, verify } = require('node:crypto');
const { check, FolioError } = require('./validation.cjs');

const repo = 'gavinforsberg/Folio';
const latest = 'https://api.github.com/repos/' + repo + '/releases/latest';
const releaseBase = 'https://github.com/' + repo + '/releases/download/';
const files = { win32: 'Folio-Windows-x64-Setup.exe', darwin: 'Folio-Mac-Universal.zip' };
const manifestName = 'Folio-update.json';
const publicKey = fs.readFileSync(path.join(__dirname, 'update-public.pem'));
const hosts = new Set([
  'api.github.com',
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
]);
const invalid = 'Folio could not verify this release. Nothing was installed.';
const unavailable = 'GitHub could not be reached. Check your internet connection and try again.';
const maxDownload = 512 * 1024 * 1024;

function versionParts(version) {
  check(
    typeof version === 'string' &&
      /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version),
    invalid
  );
  return version.split('.').map(Number);
}

function isNewer(version, installed) {
  const a = versionParts(version),
    b = versionParts(installed);
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}

function json(data) {
  try {
    return JSON.parse(data.toString('utf8'));
  } catch {
    throw new FolioError(invalid);
  }
}

function findAsset(assets, name) {
  check(Array.isArray(assets), invalid);
  const matches = assets.filter((asset) => asset?.name === name);
  check(matches.length === 1, 'The release is missing a required update file. Try again later.');
  const asset = matches[0];
  check(Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= maxDownload, invalid);
  return asset;
}

function verifyManifest(envelope, version, name, key = publicKey) {
  check(typeof envelope?.payload === 'string' && typeof envelope.signature === 'string', invalid);
  const data = Buffer.from(envelope.payload, 'base64');
  check(verify('sha256', data, key, Buffer.from(envelope.signature, 'base64')), invalid);
  const signed = json(data);
  check(signed?.repo === repo && signed.version === version, invalid);
  const asset = findAsset(signed.assets, name);
  check(typeof asset.sha256 === 'string' && /^[a-f0-9]{64}$/.test(asset.sha256), invalid);
  return asset;
}

async function request(url, signal, fetcher) {
  for (let n = 0; n <= 5; n++) {
    signal.throwIfAborted();
    const target = new URL(url);
    check(
      target.protocol === 'https:' &&
        hosts.has(target.hostname) &&
        !target.port &&
        !target.username &&
        !target.password,
      invalid
    );
    const response = await fetcher(target.href, {
      signal,
      redirect: 'manual',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        'User-Agent': 'Folio-Desktop-Updater',
        'Accept-Encoding': 'identity',
        Accept: target.href === latest ? 'application/vnd.github+json' : 'application/octet-stream',
      },
    });
    if (response.status === 200 && response.body) return response.body;
    await response.body?.cancel();
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      check(location, invalid);
      url = new URL(location, target).href;
      continue;
    }
    if ([403, 429].includes(response.status))
      throw new FolioError('GitHub temporarily limited update checks. Please try again later.');
    throw new FolioError('GitHub could not provide the update. Please try again later.');
  }
  throw new FolioError(invalid);
}

async function getJSON(url, signal, fetcher, expected) {
  const body = await request(url, AbortSignal.any([signal, AbortSignal.timeout(30000)]), fetcher);
  const chunks = [];
  let count = 0;
  for await (const chunk of body) {
    count += chunk.length;
    check(count <= (expected?.size ?? 1024 * 1024), invalid);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (expected)
    check(
      count === expected.size &&
        'sha256:' + createHash('sha256').update(bytes).digest('hex') === expected.digest,
      invalid
    );
  return json(bytes);
}

function githubAsset(release, name) {
  const asset = findAsset(release.assets, name);
  const url = releaseBase + release.tag_name + '/' + name;
  check(
    asset.state === 'uploaded' &&
      asset.browser_download_url === url &&
      /^sha256:[0-9a-f]{64}$/.test(asset.digest),
    invalid
  );
  return { ...asset, url };
}

// Match the signed version, platform, size and digest to GitHub's asset list.
// A compromised release entry or a replayed old manifest cannot authorize new bytes.
async function checkLatest({
  installed,
  platform = process.platform,
  signal,
  fetcher = globalThis.fetch,
  key = publicKey,
}) {
  const release = await getJSON(latest, signal, fetcher);
  check(
    release?.draft === false &&
      release.prerelease === false &&
      typeof release.tag_name === 'string' &&
      release.tag_name.startsWith('v'),
    invalid
  );
  const version = release.tag_name.slice(1);
  if (!isNewer(version, installed)) return null;
  const name = files[platform];
  check(name, 'Folio updates are available on Windows and macOS.');
  const envelope = githubAsset(release, manifestName);
  check(envelope.size <= 16384, invalid);
  const asset = githubAsset(release, name);
  const signed = verifyManifest(
    await getJSON(envelope.url, signal, fetcher, envelope),
    version,
    name,
    key
  );
  check(asset.digest === 'sha256:' + signed.sha256 && asset.size === signed.size, invalid);
  return { version, name, url: asset.url, size: signed.size, sha256: signed.sha256 };
}

async function download(update, file, { signal, fetcher = globalThis.fetch, progress }) {
  const body = await request(
    update.url,
    AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)]),
    fetcher
  );
  let received = 0,
    last = -1;
  const hash = createHash('sha256');
  const output = await fs.promises.open(file, 'wx', 0o600);
  try {
    for await (const chunk of body) {
      signal.throwIfAborted();
      received += chunk.length;
      check(received <= update.size, invalid);
      hash.update(chunk);
      const percent = Math.floor((received * 100) / update.size);
      if (percent !== last) {
        last = percent;
        progress({ stage: 'download', version: update.version, percent, received, total: update.size });
      }
      await output.writeFile(chunk);
    }
    await output.sync();
  } finally {
    await output.close();
  }
  check(received === update.size && hash.digest('hex') === update.sha256, invalid);
  progress({ stage: 'verify', version: update.version });
  // Re-read the closed file before handing it to the platform installer.
  const stat = fs.lstatSync(file);
  check(stat.isFile() && stat.size === update.size, invalid);
  const saved = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal })) saved.update(chunk);
  check(saved.digest('hex') === update.sha256, invalid);
}

function cleanDownloads(root) {
  try {
    if (!fs.lstatSync(root).isDirectory()) return;
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^release-[a-zA-Z0-9]{6}$/.test(entry.name)) continue;
      const dir = path.join(root, entry.name);
      for (const name of Object.values(files)) fs.rmSync(path.join(dir, name), { force: true });
      fs.rmdirSync(dir);
    }
  } catch {
    /* An installer may still be running. Retry on the next launch. */
  }
}

async function runUpdate(options) {
  const { signal, progress, root, install } = options;
  let directory,
    file,
    keep = false;
  try {
    progress({ stage: 'check' });
    const update = await checkLatest(options);
    if (!update) return { status: 'current' };
    if (!install) return { status: 'development', version: update.version };
    signal.throwIfAborted();
    fs.mkdirSync(root, { mode: 0o700, recursive: true });
    check(fs.lstatSync(root).isDirectory(), 'Choose a regular data folder for Folio.');
    directory = fs.mkdtempSync(path.join(root, 'release-'));
    file = path.join(directory, update.name);
    await download(update, file, options);
    signal.throwIfAborted();
    progress({ stage: 'install', version: update.version });
    const result = await install(file, update.version, signal);
    keep = result === 'windows' || result === 'manual';
    return { status: result, version: update.version };
  } catch (error) {
    if (signal.aborted) return { status: 'cancelled' };
    if (error instanceof FolioError) throw error;
    if (['ENOSPC', 'EACCES', 'EPERM', 'EROFS'].includes(error.code))
      throw new FolioError('Could not install the update. Check disk space and permissions.');
    throw new FolioError(unavailable);
  } finally {
    if (directory && !keep) {
      try {
        fs.rmSync(file, { force: true });
        fs.rmdirSync(directory);
      } catch {
        /* Retry on the next launch. */
      }
    }
  }
}
module.exports = { runUpdate, cleanDownloads, checkLatest, isNewer, verifyManifest, files };
