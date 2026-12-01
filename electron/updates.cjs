'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Transform, Writable, pipeline } = require('node:stream');
const { finished } = require('node:stream/promises');
const { spawn } = require('node:child_process');

const MAX_SIZE = 2 * 1024 * 1024 * 1024;
const MANIFEST_LIMIT = 100 * 1024;
const CHECK_TIMEOUT = 30_000;
const DOWNLOAD_TIMEOUT = 30 * 60_000;
const INACTIVITY_TIMEOUT = 30_000;
const CHECK_INTERVAL = 6 * 60 * 60_000;

// This is a static script, not interpolated PowerShell. It runs outside the app
// directory and never loads Electron, whose executable NSIS needs to replace.
const INSTALL_HELPER = String.raw`param(
  [Parameter(Mandatory=$true)][int]$ParentId,
  [Parameter(Mandatory=$true)][string]$InstallerPath,
  [Parameter(Mandatory=$true)][string]$AppPath,
  [Parameter(Mandatory=$true)][ValidatePattern('^[a-f0-9]{64}$')][string]$ExpectedSha256,
  [Parameter(Mandatory=$true)][long]$ExpectedSize
)
$ErrorActionPreference = 'Stop'
try {
  $parentProcess = $null
  try { $parentProcess = [System.Diagnostics.Process]::GetProcessById($ParentId) }
  catch [System.ArgumentException] { }
  if ($null -ne $parentProcess) {
    try { if (-not $parentProcess.WaitForExit(120000)) { exit 2 } }
    finally { $parentProcess.Dispose() }
  }
  $installer = Get-Item -LiteralPath $InstallerPath
  if ($installer.Length -ne $ExpectedSize) { throw 'Installer size changed.' }
  $hash = (Get-FileHash -LiteralPath $InstallerPath -Algorithm SHA256).Hash
  if ($hash -ne $ExpectedSha256) { throw 'Installer hash changed.' }
  $setup = Start-Process -FilePath $InstallerPath -ArgumentList @('/S') -Wait -PassThru
  if ($setup.ExitCode -ne 0) { exit 3 }
  Start-Process -FilePath $AppPath -WorkingDirectory ([System.IO.Path]::GetDirectoryName($AppPath))
  exit 0
} catch { exit 1 }
`;

function versionParts(value) {
  if (typeof value !== 'string' || value.length > 100 ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) {
    throw new Error('Update version must be a stable x.y.z version.');
  }
  return value.split('.').map(BigInt);
}

function newerVersion(candidate, current) {
  const a = versionParts(candidate);
  const b = versionParts(current);
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function dropboxUrl(value, executable = false) {
  if (typeof value !== 'string' || value.length > 8192) {
    throw new Error('Update URL must be an HTTPS Dropbox URL without credentials or fragments.');
  }
  // Dropbox appends an empty fragment to its download redirects; it is never
  // sent to the server, so strip it before validating the URL.
  value = value.replace(/#+$/, '');
  if (/[\s\\#]/.test(value)) {
    throw new Error('Update URL must be an HTTPS Dropbox URL without credentials or fragments.');
  }
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid update URL.'); }
  const matches = (domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      (url.port && url.port !== '443') || (!matches('dropbox.com') && !matches('dropboxusercontent.com'))) {
    throw new Error('Only HTTPS Dropbox/dropboxusercontent update URLs are allowed.');
  }
  if (executable) {
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { throw new Error('Invalid installer URL path.'); }
    if (!/\.exe$/i.test(pathname)) throw new Error('Update installer URL must point to an .exe file.');
  }
  if (matches('dropbox.com')) {
    url.searchParams.delete('raw');
    url.searchParams.set('dl', '1');
  }
  return url.href;
}

function exactKeys(value, keys, description) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) {
    throw new Error(`Invalid ${description} schema.`);
  }
}

function verifyEnvelope(envelope, publicKeyPath) {
  exactKeys(envelope, ['payload', 'signature'], 'signed update');
  const p = envelope.payload;
  exactKeys(p, ['version', 'url', 'sha256', 'size', 'notes', 'publishedAt'], 'update payload');
  versionParts(p.version);
  dropboxUrl(p.url, true);
  if (typeof p.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(p.sha256)) {
    throw new Error('Invalid update SHA256.');
  }
  if (!Number.isSafeInteger(p.size) || p.size <= 0 || p.size > MAX_SIZE) {
    throw new Error('Invalid installer size (maximum 2 GiB).');
  }
  if (typeof p.notes !== 'string' || p.notes.length > 30_000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(p.notes) || /<\/?[a-z][^>]*>/i.test(p.notes)) {
    throw new Error('Release notes must be plain text, at most 30000 characters.');
  }
  if (typeof p.publishedAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(p.publishedAt) ||
      !Number.isFinite(Date.parse(p.publishedAt)) ||
      new Date(p.publishedAt).toISOString() !== (p.publishedAt.length === 20 ? p.publishedAt.replace('Z', '.000Z') : p.publishedAt)) {
    throw new Error('Invalid update publication date; use an ISO UTC timestamp.');
  }
  if (typeof envelope.signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(envelope.signature)) {
    throw new Error('Missing or invalid update signature.');
  }
  const signature = Buffer.from(envelope.signature, 'base64');
  if (signature.length !== 64 || signature.toString('base64') !== envelope.signature) {
    throw new Error('Invalid update signature encoding.');
  }
  let key;
  try { key = crypto.createPublicKey(fs.readFileSync(publicKeyPath)); }
  catch { throw new Error('Update verification key is missing or invalid (electron/update-public.pem).'); }
  if (key.asymmetricKeyType !== 'ed25519' ||
      !crypto.verify(null, Buffer.from(JSON.stringify(p), 'utf8'), key, signature)) {
    throw new Error('Update signature verification failed.');
  }
  return p;
}

function createUpdater({ app, net, getWindow, beforeInstall = () => true }) {
  const updatesDir = path.join(app.getPath('userData'), 'updates');
  const settingsPath = path.join(updatesDir, 'state.json');
  const publicKeyPath = path.join(__dirname, 'update-public.pem');
  const state = {
    version: app.getVersion(), feedUrl: '', status: 'idle', available: null,
    progress: 0, error: '', releaseNotes: null,
  };
  let saved = { feedUrl: '', shownVersion: '', pending: null };
  let selected = null;
  let operation = null;
  let started = false;
  let disposed = false;
  let interval = null;
  let activeAbort = null;
  let installCommitted = false;

  const getState = () => JSON.parse(JSON.stringify(state));
  function publish(patch) {
    Object.assign(state, patch);
    if (disposed) return;
    try {
      const window = getWindow();
      if (window && !window.isDestroyed?.() && !window.webContents.isDestroyed?.()) {
        window.webContents.send('updates:state', getState());
      }
    } catch { /* Closing windows must not break an update or its persistence. */ }
  }
  function ensureActive() {
    if (disposed) throw new Error('Updater has been disposed.');
  }
  function persist(next) {
    fs.mkdirSync(updatesDir, { recursive: true });
    const temporary = `${settingsPath}.${crypto.randomBytes(12).toString('hex')}.tmp`;
    let owned = false;
    try {
      const fd = fs.openSync(temporary, 'wx', 0o600);
      owned = true;
      try { fs.writeFileSync(fd, JSON.stringify(next)); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(temporary, settingsPath);
      owned = false;
      saved = next;
    } finally {
      if (owned) fs.unlinkSync(temporary);
    }
  }
  try {
    if (fs.existsSync(settingsPath)) {
      if (fs.statSync(settingsPath).size > 256 * 1024) throw new Error('Stored update settings are too large.');
      const loaded = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      exactKeys(loaded, ['feedUrl', 'shownVersion', 'pending'], 'stored update settings');
      if (typeof loaded.feedUrl !== 'string' || typeof loaded.shownVersion !== 'string') {
        throw new Error('Invalid stored update settings.');
      }
      loaded.feedUrl = loaded.feedUrl ? dropboxUrl(loaded.feedUrl) : '';
      if (loaded.shownVersion) versionParts(loaded.shownVersion);
      saved = loaded;
      state.feedUrl = saved.feedUrl;
      if (saved.pending) {
        const pending = verifyEnvelope(saved.pending, publicKeyPath);
        if (pending.version === state.version && saved.shownVersion !== state.version) {
          state.releaseNotes = { version: pending.version, notes: pending.notes };
        }
      }
    }
  } catch (error) {
    state.status = 'error';
    state.error = `Cannot load update settings: ${error.message}`;
  }

  function schedule() {
    if (interval) clearInterval(interval);
    interval = null;
    if (started && !disposed && state.feedUrl) {
      interval = setInterval(() => { void check(); }, CHECK_INTERVAL);
      interval.unref?.();
    }
  }
  function setFeed(url) {
    if (disposed || operation || installCommitted) return getState();
    try {
      const feedUrl = url === '' ? '' : dropboxUrl(url);
      persist({ ...saved, feedUrl });
      selected = null;
      publish({ feedUrl, status: 'idle', available: null, progress: 0, error: '' });
      schedule();
    } catch (error) { publish({ status: 'error', error: error.message }); }
    return getState();
  }

  // One deadline covers redirects, headers, body consumption and disk backpressure.
  // Manual redirects are aborted and reissued only after validating the new URL.
  function transfer(initialUrl, sink, { limit, timeout, onChunk = () => {} }) {
    return new Promise((resolve, reject) => {
      let request = null;
      let response = null;
      let meter = null;
      let settled = false;
      let redirects = 0;
      let bytes = 0;
      let idle = null;
      let deadline = null;
      const complete = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        clearTimeout(idle);
        if (activeAbort === cancel) activeAbort = null;
        if (error) {
          try { request?.abort(); } catch { }
          response?.destroy?.();
          meter?.destroy();
          sink.destroy();
          reject(error);
        } else resolve(bytes);
      };
      const cancel = (error = new Error('Update request cancelled.')) => complete(error);
      const touch = () => {
        if (settled) return;
        clearTimeout(idle);
        idle = setTimeout(() => complete(new Error('Update transfer inactivity timeout.')), INACTIVITY_TIMEOUT);
      };
      activeAbort = cancel;
      deadline = setTimeout(() => complete(new Error('Update transfer overall timeout.')), timeout);
      sink.on('error', complete);
      function issue(url) {
        if (settled) return;
        try {
          ensureActive();
          url = dropboxUrl(url);
          const next = net.request({ url, method: 'GET', redirect: 'manual', credentials: 'omit', useSessionCookies: false });
          request = next;
          touch();
          next.setHeader('Accept-Encoding', 'identity');
          next.on('error', (error) => { if (request === next) complete(error); });
          next.on('abort', () => { if (request === next && !settled) complete(new Error('Update request aborted.')); });
          next.on('login', () => complete(new Error('Update downloads must not require authentication.')));
          const redirect = (location) => {
            if (settled || request !== next) return;
            try {
              if (++redirects > 5) throw new Error('Too many update redirects (maximum 5).');
              if (typeof location !== 'string' || /[\s\\#]/.test(location.replace(/#+$/, ''))) throw new Error('Invalid update redirect.');
              const target = dropboxUrl(new URL(location.replace(/#+$/, ''), url).href);
              request = null;
              next.abort();
              response?.destroy?.();
              response = null;
              issue(target);
            } catch (error) { complete(error); }
          };
          next.on('redirect', (_status, _method, location) => redirect(location));
          next.on('response', (incoming) => {
            if (settled || request !== next) { incoming.destroy?.(); return; }
            response = incoming;
            incoming.on('error', (error) => { if (request === next) complete(error); });
            touch();
            const header = (name) => {
              const value = incoming.headers[name];
              return Array.isArray(value) && value.length === 1 ? value[0] : value;
            };
            if ([301, 302, 303, 307, 308].includes(incoming.statusCode)) {
              redirect(header('location'));
              return;
            }
            if (incoming.statusCode !== 200) { complete(new Error(`Update server returned HTTP ${incoming.statusCode}.`)); return; }
            const length = header('content-length');
            if (length !== undefined && (!/^\d+$/.test(String(length)) || Number(length) > limit)) {
              complete(new Error('Update response exceeds its allowed size.')); return;
            }
            const encoding = header('content-encoding');
            if (encoding && encoding !== 'identity') { complete(new Error('Encoded update responses are not supported.')); return; }
            meter = new Transform({
              transform(chunk, _encoding, callback) {
                touch();
                bytes += chunk.length;
                if (bytes > limit) { callback(new Error('Update response exceeds its allowed size.')); return; }
                try { onChunk(chunk, bytes); callback(null, chunk); } catch (error) { callback(error); }
              },
            });
            pipeline(incoming, meter, sink, (error) => complete(error));
          });
          next.end();
        } catch (error) { complete(error); }
      }
      issue(initialUrl);
    });
  }

  async function check() {
    if (disposed || operation || installCommitted) return getState();
    operation = 'check';
    selected = null;
    publish({ status: 'checking', available: null, progress: 0, error: '' });
    try {
      if (!state.feedUrl) throw new Error('No update feed configured. Set an HTTPS Dropbox update.json URL.');
      const chunks = [];
      const sink = new Writable({ write(chunk, _encoding, callback) { chunks.push(chunk); callback(); } });
      await transfer(state.feedUrl, sink, { limit: MANIFEST_LIMIT, timeout: CHECK_TIMEOUT });
      ensureActive();
      let envelope;
      try { envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
      catch { throw new Error('Update manifest is not valid UTF-8 JSON.'); }
      const payload = verifyEnvelope(envelope, publicKeyPath);
      if (newerVersion(payload.version, state.version)) {
        selected = envelope;
        publish({ status: 'available', available: {
          version: payload.version, notes: payload.notes, publishedAt: payload.publishedAt,
        } });
      } else publish({ status: 'idle' });
    } catch (error) { publish({ status: 'error', error: error.message }); }
    finally { operation = null; }
    return getState();
  }

  async function downloadAndInstall() {
    if (disposed || operation || installCommitted) return getState();
    operation = 'install';
    let partial = null;
    let ownsPartial = false;
    let output = null;
    let child = null;
    let previousSaved = null;
    let pendingWritten = false;
    try {
      if (!selected) throw new Error('No verified newer update is available. Check for updates first.');
      const payload = verifyEnvelope(selected, publicKeyPath);
      if (!newerVersion(payload.version, state.version)) throw new Error('Update is not newer than this app.');
      if (process.platform !== 'win32') throw new Error('Update installation is supported only on Windows.');
      if (await beforeInstall() === false) throw new Error('Update installation is blocked while the app is busy.');
      ensureActive();
      publish({ status: 'downloading', progress: 0, error: '' });
      fs.mkdirSync(updatesDir, { recursive: true });
      partial = path.join(updatesDir, `${payload.version}.part`);
      const installer = path.join(updatesDir, `${payload.version}.exe`);
      const fd = fs.openSync(partial, 'wx', 0o600);
      ownsPartial = true;
      try { output = fs.createWriteStream(partial, { fd, autoClose: true }); }
      catch (error) { fs.closeSync(fd); throw error; }
      output.on('error', () => {});
      const hash = crypto.createHash('sha256');
      const size = await transfer(payload.url, output, {
        limit: payload.size, timeout: DOWNLOAD_TIMEOUT,
        onChunk(chunk, bytes) {
          hash.update(chunk);
          const progress = Math.min(99, Math.floor(bytes / payload.size * 100));
          if (progress !== state.progress) publish({ progress });
        },
      });
      ensureActive();
      if (size !== payload.size) throw new Error('Installer size verification failed.');
      if (hash.digest('hex') !== payload.sha256) throw new Error('Installer SHA256 verification failed.');
      fs.renameSync(partial, installer);
      ownsPartial = false;
      publish({ progress: 100 });
      if (await beforeInstall() === false) throw new Error('Update installation is blocked while the app is busy.');
      ensureActive();
      const helper = path.join(updatesDir, `install-helper-${crypto.randomBytes(16).toString('hex')}.ps1`);
      fs.writeFileSync(helper, INSTALL_HELPER, { flag: 'wx', mode: 0o600 });
      previousSaved = saved;
      persist({ ...saved, pending: selected });
      pendingWritten = true;
      publish({ status: 'installing', error: '' });
      const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      await new Promise((resolve, reject) => {
        child = spawn(powershell, [
          '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper,
          '-ParentId', String(process.pid), '-InstallerPath', installer,
          '-AppPath', app.getPath('exe'), '-ExpectedSha256', payload.sha256, '-ExpectedSize', String(payload.size),
        ], { detached: true, windowsHide: true, stdio: 'ignore', shell: false, cwd: updatesDir });
        child.once('error', reject);
        child.once('spawn', resolve);
      });
      ensureActive();
      child.unref();
      installCommitted = true;
      app.quit();
    } catch (error) {
      installCommitted = false;
      try { child?.kill(); } catch { }
      if (pendingWritten) {
        try { persist(previousSaved); }
        catch (persistError) { error = new Error(`${error.message} Could not restore pending notes: ${persistError.message}`); }
      }
      publish({ status: 'error', error: error.message });
    } finally {
      if (output && !output.closed) {
        output.destroy();
        await finished(output).catch(() => {});
      }
      if (ownsPartial) {
        try { fs.unlinkSync(partial); }
        catch (error) {
          if (error.code !== 'ENOENT') publish({ status: 'error', error: `${state.error} Could not remove partial download: ${error.message}` });
        }
      }
      operation = null;
    }
    return getState();
  }

  function acknowledgeNotes() {
    if (disposed || operation || installCommitted || !state.releaseNotes) return getState();
    try {
      persist({ ...saved, shownVersion: state.releaseNotes.version, pending: null });
      publish({ releaseNotes: null });
    } catch (error) { publish({ status: 'error', error: error.message }); }
    return getState();
  }
  function start() {
    if (started || disposed) return getState();
    started = true;
    publish({});
    schedule();
    if (state.feedUrl) void check();
    return getState();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (interval) clearInterval(interval);
    interval = null;
    activeAbort?.(new Error('Updater disposed; update transfer cancelled.'));
  }

  return { getState, setFeed, check, downloadAndInstall, acknowledgeNotes, start, dispose };
}

module.exports = { createUpdater };
