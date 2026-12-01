'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const MAX_SIZE = 2 * 1024 * 1024 * 1024;
const MANIFEST_LIMIT = 100 * 1024;

function version(value) {
  if (typeof value !== 'string' || value.length > 100 ||
      !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) {
    throw new Error('package.version must be a stable x.y.z version.');
  }
  return value;
}

function installerUrl(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\s\\#]/.test(value)) {
    throw new Error('Supply an HTTPS Dropbox .exe URL without credentials or fragments.');
  }
  let url;
  try { url = new URL(value); } catch { throw new Error('Invalid installer URL.'); }
  const matches = (domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      (url.port && url.port !== '443') || (!matches('dropbox.com') && !matches('dropboxusercontent.com'))) {
    throw new Error('Only HTTPS Dropbox/dropboxusercontent installer URLs are allowed.');
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { throw new Error('Invalid installer URL path.'); }
  if (!/\.exe$/i.test(pathname)) throw new Error('Installer URL must point to an .exe file.');
  if (matches('dropbox.com')) {
    url.searchParams.delete('raw');
    url.searchParams.set('dl', '1');
  }
  return url.href;
}

function argumentsFrom(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i];
    if (!['--init-key', '--url', '--notes'].includes(name) || Object.hasOwn(options, name)) {
      throw new Error(`Unknown or repeated option: ${name}`);
    }
    if (name === '--init-key') options[name] = true;
    else {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${name}.`);
      options[name] = value;
    }
  }
  if (options['--init-key']) {
    if (Object.keys(options).length !== 1) throw new Error('Use --init-key alone for build preparation.');
  } else if (!options['--url']) {
    throw new Error('Usage: node scripts/release-update.cjs --url <Dropbox exe URL> [--notes <json-or-text-path>]\n       node scripts/release-update.cjs --init-key');
  }
  return options;
}

// Private keys are created exclusively and are never replaced, including when
// public-key creation is interrupted. A public-only checkout must recover its
// original private key, not generate a new identity for existing installations.
function signingKey() {
  const privatePath = path.join(ROOT, 'build', 'update-private.pem');
  const publicPath = path.join(ROOT, 'electron', 'update-public.pem');
  const buildDir = path.dirname(privatePath);
  if (!fs.statSync(path.dirname(publicPath)).isDirectory()) throw new Error('Missing electron directory.');
  fs.mkdirSync(buildDir, { recursive: true });
  if (!fs.existsSync(privatePath)) {
    if (fs.existsSync(publicPath)) {
      throw new Error('Public update key exists without its private key. Restore build/update-private.pem; refusing to replace the public key.');
    }
    const pair = crypto.generateKeyPairSync('ed25519');
    const pem = pair.privateKey.export({ type: 'pkcs8', format: 'pem' });
    try { fs.writeFileSync(privatePath, pem, { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  let privateKey;
  try { privateKey = crypto.createPrivateKey(fs.readFileSync(privatePath)); }
  catch { throw new Error('The existing private update key is invalid; it was not overwritten.'); }
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('The existing private update key is not Ed25519; it was not overwritten.');
  const derivedPublic = crypto.createPublicKey(privateKey);
  const expected = derivedPublic.export({ type: 'spki', format: 'der' });
  const checkPublic = () => {
    let stored;
    try { stored = crypto.createPublicKey(fs.readFileSync(publicPath)); }
    catch { throw new Error('The existing public update key is invalid; it was not overwritten.'); }
    if (stored.asymmetricKeyType !== 'ed25519' || !stored.export({ type: 'spki', format: 'der' }).equals(expected)) {
      throw new Error('Update public/private keys do not match; neither key was overwritten.');
    }
  };
  if (!fs.existsSync(publicPath)) {
    try { fs.writeFileSync(publicPath, derivedPublic.export({ type: 'spki', format: 'pem' }), { flag: 'wx', mode: 0o644 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  checkPublic();
  return privateKey;
}

function releaseNotes(notesArgument, releaseVersion) {
  const notesPath = notesArgument ? path.resolve(process.cwd(), notesArgument) : path.join(ROOT, 'electron', 'release-notes.json');
  if (fs.statSync(notesPath).size > 256 * 1024) throw new Error('Release notes file is too large.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(notesPath));
  let notes = text;
  if (path.extname(notesPath).toLowerCase() === '.json') {
    let document;
    try { document = JSON.parse(text); } catch { throw new Error('Release notes are not valid JSON.'); }
    if (!document || typeof document !== 'object' || Array.isArray(document) ||
        Object.keys(document).length !== 2 || !Object.hasOwn(document, 'version') || !Object.hasOwn(document, 'notes')) {
      throw new Error('Release notes JSON must contain exactly {version, notes}.');
    }
    if (document.version !== releaseVersion) throw new Error('Release notes version does not match package.version.');
    notes = document.notes;
  }
  if (typeof notes !== 'string' || notes.length > 30_000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(notes) || /<\/?[a-z][^>]*>/i.test(notes)) {
    throw new Error('Release notes must be plain text, at most 30000 characters.');
  }
  return notes;
}

async function main() {
  const options = argumentsFrom(process.argv.slice(2));
  if (options['--init-key']) {
    signingKey();
    console.log('Update signing keys are ready. Package electron/update-public.pem; keep build/update-private.pem private.');
    return;
  }
  const releaseVersion = version(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  const url = installerUrl(options['--url']);
  const notes = releaseNotes(options['--notes'], releaseVersion);
  const installer = path.join(ROOT, 'installer-output', 'Byte AI Installer.exe');
  const stat = fs.statSync(installer);
  if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_SIZE) throw new Error('Built installer must be a nonempty file no larger than 2 GiB.');
  const hash = crypto.createHash('sha256');
  let size = 0;
  for await (const chunk of fs.createReadStream(installer)) {
    size += chunk.length;
    if (size > MAX_SIZE || size > stat.size) throw new Error('Installer changed while hashing. Finish building/signing it before releasing.');
    hash.update(chunk);
  }
  const after = fs.statSync(installer);
  if (size !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) {
    throw new Error('Installer changed while hashing. Finish building/signing it before releasing.');
  }
  const payload = { version: releaseVersion, url, sha256: hash.digest('hex'), size, notes, publishedAt: new Date().toISOString() };
  const signature = crypto.sign(null, Buffer.from(JSON.stringify(payload), 'utf8'), signingKey()).toString('base64');
  const manifest = `${JSON.stringify({ payload, signature }, null, 2)}\n`;
  if (Buffer.byteLength(manifest) > MANIFEST_LIMIT) throw new Error('Signed manifest exceeds 100 KiB. Shorten the release notes or URL.');
  const destination = path.join(ROOT, 'installer-output', 'update.json');
  const temporary = `${destination}.${crypto.randomBytes(12).toString('hex')}.tmp`;
  let owned = false;
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    owned = true;
    try { fs.writeFileSync(fd, manifest); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    fs.renameSync(temporary, destination);
    owned = false;
  } finally {
    if (owned) fs.unlinkSync(temporary);
  }
  console.log(`Signed update ${releaseVersion}: ${destination}`);
  console.log(`Installer: ${size} bytes; SHA256 ${payload.sha256}`);
  console.log('No files were uploaded. Upload the exact installer and update.json to Dropbox, then configure the feed URL in the app.');
}

main().catch((error) => {
  console.error(`Release update failed: ${error.message}`);
  process.exitCode = 1;
});
