'use strict';

// MCP SDK 1.32.x (CommonJS exports). No provider catalog, subprocesses, or implicit trust.
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { UnauthorizedError } = require('@modelcontextprotocol/sdk/client/auth.js');
const { AjvJsonSchemaValidator } = require('@modelcontextprotocol/sdk/validation/ajv');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const { ToolListChangedNotificationSchema, ErrorCode } = require('@modelcontextprotocol/sdk/types.js');

const REQUEST_MS = 20000;
const LOGIN_MS = 120000;
const CONNECT_MS = 180000;
const MAX_TOOLS = 200;
const MAX_SCHEMA = 32768;
const MAX_CATALOG = 1024 * 1024;
const MAX_RESPONSE = 2 * 1024 * 1024;
const MAX_OUTPUT = 30000;
const CALLBACK_PATH = '/oauth/callback';

// Only these local messages cross IPC; SDK/server error messages can contain secrets.
class PluginError extends Error {
  constructor(message, auth = false) {
    super(message);
    this.auth = auth;
  }
}
const cancelled = () => new PluginError('Plugin operation cancelled.');
const loginRequired = () => new PluginError('Authentication expired or was refused. Click Connect to authorize again.', true);
const oauthUnsupported = () => new PluginError('OAuth requires discovered metadata and dynamic client registration. Use personal token mode if this provider requires a pre-registered client.', true);

function endpoint(value, allowQuery = false) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\]/.test(value)) {
    throw new PluginError('Invalid plugin URL.');
  }
  let url;
  try { url = new URL(value); } catch { throw new PluginError('Invalid plugin URL.'); }
  const authority = value.match(/^https?:\/\/([^/?#]+)/i)?.[1];
  const loopback = /^127(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(url.hostname)
    && url.hostname.split('.').every(n => Number(n) <= 255);
  // Check original spelling too: do not accept integer, octal, shorthand, or DNS localhost.
  const numeric = authority === url.host && (loopback || url.hostname === '[::1]');
  if (!authority || url.username || url.password || value.includes('#') || authority.includes('@')
      || (url.protocol !== 'https:' && !(url.protocol === 'http:' && numeric))) {
    throw new PluginError('Use HTTPS or an explicit numeric loopback HTTP URL, without credentials or fragments.');
  }
  if (!allowQuery && url.search) {
    throw new PluginError('Endpoint query strings are not supported. Supply credentials using token mode.');
  }
  return url;
}

function boundedJSON(value, limit, message) {
  let text;
  try { text = JSON.stringify(value); } catch { throw new PluginError(message); }
  if (typeof text !== 'string' || Buffer.byteLength(text) > limit) throw new PluginError(message);
  return text;
}

function schemaValidator(schema) {
  boundedJSON(schema, MAX_SCHEMA, 'Tool JSON schema exceeds the 32 KiB limit.');
  const visit = (value, depth) => {
    if (depth > 32) throw new PluginError('Tool JSON schema is too deeply nested.');
    if (value && typeof value === 'object') {
      if (typeof value.$ref === 'string' && !value.$ref.startsWith('#')) {
        throw new PluginError('External JSON schema references are not supported.');
      }
      for (const child of Object.values(value)) visit(child, depth + 1);
    }
  };
  visit(schema, 0);
  try {
    // Isolate schemas: a remote $id must not reuse a different tool's cached validator.
    const ajv = new Ajv({ strict: false, validateSchema: false, validateFormats: true,
      allErrors: false, logger: false }); // Never log untrusted schemas or data.
    addFormats(ajv);
    return new AjvJsonSchemaValidator(ajv).getValidator(schema);
  } catch { throw new PluginError('Provider returned an unsupported tool JSON schema.'); }
}

function createPluginManager({ app, shell, getWindow, safeStorage: injectedStorage }) {
  const safeStorage = injectedStorage || require('electron').safeStorage;
  const filename = path.join(app.getPath('userData'), 'plugins.json');
  const profiles = new Map();
  const connectVersions = new Map();
  const redactions = new Set();
  let loading;
  let writes = Promise.resolve();
  let disposed = false;

  function secureStorage() {
    if (!safeStorage?.isEncryptionAvailable()
        || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
      throw new PluginError('OS secure encryption is unavailable. Secret storage is refused.');
    }
  }
  function rememberSecrets(secret) {
    for (const key of ['token', 'access_token', 'refresh_token', 'id_token', 'client_secret',
      'registration_access_token', 'code_verifier']) {
      if (typeof secret?.[key] === 'string' && secret[key]) redactions.add(secret[key]);
    }
    if (secret && typeof secret === 'object') {
      for (const value of Object.values(secret)) if (value && typeof value === 'object') rememberSecrets(value);
    }
  }
  function redact(text) {
    for (const secret of [...redactions].sort((a, b) => b.length - a.length)) {
      text = text.split(JSON.stringify(secret).slice(1, -1)).join('[REDACTED]');
    }
    return text;
  }
  function errorText(error) {
    if (error instanceof PluginError) return error.message;
    if (error instanceof UnauthorizedError || error?.code === 401 || error?.code === 403) return loginRequired().message;
    if (error?.code === ErrorCode.RequestTimeout || error?.name === 'TimeoutError') return 'Plugin request timed out.';
    return 'MCP request failed. Check the endpoint, authentication, and provider compatibility.';
  }
  function summary(p) {
    return { id: p.id, name: p.name, url: p.url, auth: p.auth, status: p.status,
      error: p.error, toolCount: p.catalog.size };
  }
  function summaries() { return [...profiles.values()].map(summary); }
  function broadcast() {
    try {
      const window = getWindow?.();
      if (window && !window.isDestroyed?.() && !window.webContents?.isDestroyed?.()) {
        window.webContents.send('plugins:state', summaries());
      }
    } catch { /* A window may close between the checks and send. */ }
  }
  function status(p, value, error = '') {
    p.status = value;
    p.error = error;
    if (value !== 'connected') p.catalog.clear();
    broadcast();
  }
  function checkAlive(s) {
    if (disposed || s.controller.signal.aborted || s.profile.session !== s
        || profiles.get(s.profile.id) !== s.profile) throw cancelled();
    if (s.fatal) throw s.fatal;
  }
  function persist() {
    // Serialize writes and take the snapshot at execution time, never capture stale credentials.
    const write = writes.catch(() => {}).then(async () => {
      const data = JSON.stringify({ version: 1, profiles: [...profiles.values()].map(p => ({
        id: p.id, name: p.name, url: p.url, auth: p.auth, enabled: p.enabled,
        ...(p.encrypted ? { encrypted: p.encrypted } : {})
      })) });
      const temporary = `${filename}.${randomBytes(8).toString('hex')}.tmp`;
      let handle;
      try {
        handle = await fs.open(temporary, 'wx', 0o600);
        await handle.writeFile(data, 'utf8');
        await handle.sync();
        await handle.close();
        handle = undefined;
        await fs.rename(temporary, filename);
      } catch {
        throw new PluginError('Could not save plugin settings securely.');
      } finally {
        await handle?.close().catch(() => {});
        await fs.unlink(temporary).catch(() => {});
      }
    });
    writes = write;
    return write;
  }
  function validate(config) {
    if (!config || typeof config.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(config.id)
        || typeof config.name !== 'string' || !config.name.trim() || config.name.length > 120
        || /[\u0000-\u001f]/.test(config.name) || !['oauth', 'token', 'none'].includes(config.auth)) {
      throw new PluginError('Provide a valid plugin id, name, and authentication mode.');
    }
    return { id: config.id, name: config.name.trim(), url: endpoint(config.url).href, auth: config.auth };
  }
  async function load() {
    if (disposed) throw cancelled();
    if (!loading) loading = (async () => {
      let raw;
      try {
        if ((await fs.stat(filename)).size > 4 * MAX_RESPONSE) throw new Error();
        raw = JSON.parse(await fs.readFile(filename, 'utf8'));
      } catch (error) {
        if (error.code === 'ENOENT') return;
        throw new PluginError('Plugin settings are unreadable; refusing to overwrite them.');
      }
      try {
        if (raw.version !== 1 || !Array.isArray(raw.profiles) || raw.profiles.length > 100) throw new Error();
        const loaded = new Map();
        for (const item of raw.profiles) {
          const data = validate(item);
          if (loaded.has(data.id) || typeof item.enabled !== 'boolean'
              || (item.encrypted !== undefined && typeof item.encrypted !== 'string')) throw new Error();
          loaded.set(data.id, { ...data, enabled: item.enabled, encrypted: item.encrypted,
            status: 'disconnected', error: '', catalog: new Map(), attempted: false });
        }
        for (const [id, p] of loaded) profiles.set(id, p);
      } catch { throw new PluginError('Plugin settings are invalid; refusing to overwrite them.'); }
    })();
    await loading;
    if (disposed) throw cancelled();
  }
  function secrets(p) {
    if (p.secret) return p.secret;
    if (!p.encrypted) return (p.secret = {});
    secureStorage();
    try {
      const data = JSON.parse(safeStorage.decryptString(Buffer.from(p.encrypted, 'base64')));
      if (data.binding?.id !== p.id || data.binding?.url !== p.url || data.binding?.auth !== p.auth
          || !data.secret || typeof data.secret !== 'object') throw new Error();
      rememberSecrets(data.secret);
      return (p.secret = data.secret);
    } catch { throw new PluginError('Saved plugin credentials could not be decrypted. Connect with new credentials.'); }
  }
  function encryptSecrets(p, secret) {
    secureStorage();
    rememberSecrets(secret);
    const data = boundedJSON({ binding: { id: p.id, url: p.url, auth: p.auth },
      secret }, 256 * 1024, 'OAuth credentials exceed the storage limit.');
    try { p.encrypted = safeStorage.encryptString(data).toString('base64'); }
    catch { throw new PluginError('Could not encrypt plugin credentials.'); }
  }
  async function saveSecrets(s) {
    checkAlive(s);
    encryptSecrets(s.profile, s.secret);
    await persist();
    checkAlive(s);
  }

  async function callbackServer(s) {
    const state = randomBytes(32).toString('base64url');
    let settle;
    let finished = false;
    const result = new Promise(resolve => { settle = resolve; });
    const server = http.createServer((request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Content-Type', 'text/plain; charset=utf-8');
      let url;
      try { url = new URL(request.url, 'http://127.0.0.1'); } catch { /* Invalid request target. */ }
      if (!url || request.method !== 'GET' || request.url.split('?')[0] !== CALLBACK_PATH
          || request.headers.host !== new URL(s.callback.url).host) {
        response.writeHead(404).end('Not found.');
        return;
      }
      const states = url.searchParams.getAll('state');
      const received = Buffer.from(states[0] || '');
      const expected = Buffer.from(state);
      let error;
      if (states.length !== 1 || received.length !== expected.length || !timingSafeEqual(received, expected)) {
        error = new PluginError('OAuth callback state mismatch. Authorization cancelled.', true);
      } else if (url.searchParams.has('error')) {
        error = new PluginError('OAuth authorization was denied. No retry was attempted.', true);
      } else if (url.searchParams.getAll('code').length !== 1 || !url.searchParams.get('code')
          || url.searchParams.get('code').length > 8192) {
        error = new PluginError('Invalid OAuth callback. Authorization cancelled.', true);
      }
      const code = url.searchParams.get('code');
      if (code) redactions.add(code);
      response.writeHead(error ? 400 : 200);
      response.end(error ? 'Authorization failed. Return to Byte AI.' : 'Authorization received. You can return to Byte AI.');
      finish(error ? { error } : { code });
      if (error) { s.fatal = error; s.controller.abort(); }
    });
    server.requestTimeout = 5000;
    server.headersTimeout = 5000;
    server.maxHeadersCount = 32;
    const finish = value => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      s.controller.signal.removeEventListener('abort', abort);
      server.close();
      server.closeAllConnections();
      settle(value);
    };
    const abort = () => finish({ error: cancelled() });
    const timer = setTimeout(() => {
      s.fatal = new PluginError('OAuth authorization timed out.', true);
      finish({ error: s.fatal });
      s.controller.abort();
    }, LOGIN_MS);
    s.callback = { state, result, cancel: () => finish({ error: cancelled() }), url: undefined };
    s.controller.signal.addEventListener('abort', abort, { once: true });
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      s.callback.url = `http://127.0.0.1:${server.address().port}${CALLBACK_PATH}`;
      server.on('error', () => finish({ error: new PluginError('OAuth callback listener failed.', true) }));
      checkAlive(s);
    } catch (error) {
      finish({ error: cancelled() });
      // A cancellation before listen completes must also close the newly bound listener.
      server.close();
      server.closeAllConnections();
      throw error;
    }
  }

  function provider(s) {
    const interactive = () => {
      checkAlive(s);
      if (!s.interactive || !s.callback) throw loginRequired();
    };
    return {
      get redirectUrl() { return s.callback?.url || s.secret.redirectUrl; },
      get clientMetadata() {
        return { client_name: 'Byte AI', redirect_uris: [s.callback?.url || s.secret.redirectUrl],
          grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' };
      },
      state() { interactive(); return s.callback.state; },
      clientInformation() {
        checkAlive(s);
        // DCR servers may bind the exact port. Re-register on a new interactive flow.
        if (s.interactive && s.secret.redirectUrl !== s.callback?.url) return undefined;
        return s.secret.clientInformation;
      },
      async saveClientInformation(value) {
        interactive();
        s.secret.clientInformation = value;
        s.secret.redirectUrl = s.callback.url;
        await saveSecrets(s);
      },
      tokens() {
        checkAlive(s);
        if (s.secret.expiresAt && s.secret.expiresAt <= Date.now() + 10000) throw loginRequired();
        return s.secret.tokens;
      },
      async saveTokens(value) {
        interactive();
        if (!value.access_token || value.token_type?.toLowerCase() !== 'bearer') throw loginRequired();
        s.secret.tokens = value; // Preserve SDK 1.32 issuer binding, refresh token, and extras.
        s.secret.expiresAt = value.expires_in === undefined ? undefined : Date.now() + value.expires_in * 1000;
        await saveSecrets(s);
      },
      async saveCodeVerifier(value) {
        interactive();
        s.verifier = value;
        redactions.add(value);
      },
      codeVerifier() { interactive(); if (!s.verifier) throw loginRequired(); return s.verifier; },
      discoveryState() { checkAlive(s); return s.discovery; },
      async saveDiscoveryState(value) {
        interactive();
        const metadata = value.authorizationServerMetadata;
        if (!metadata?.authorization_endpoint || !metadata.token_endpoint || !metadata.registration_endpoint) throw oauthUnsupported();
        const issuer = endpoint(value.authorizationServerUrl, true);
        if (!metadata.issuer || new URL(metadata.issuer).href !== issuer.href) {
          throw new PluginError('OAuth issuer metadata does not match the discovered issuer.', true);
        }
        for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint']) endpoint(metadata[key], true);
        if (new URL(metadata.authorization_endpoint).protocol !== 'https:') {
          throw new PluginError('OAuth authorization must use an HTTPS URL.', true);
        }
        s.discovery = value;
        s.secret.discovery = value;
        await saveSecrets(s);
      },
      async redirectToAuthorization(value) {
        interactive();
        const url = endpoint(value.href, true);
        const discovered = s.discovery?.authorizationServerMetadata?.authorization_endpoint;
        const base = discovered && new URL(discovered);
        if (s.opened || url.protocol !== 'https:' || !base || url.origin !== base.origin || url.pathname !== base.pathname
            || url.searchParams.get('state') !== s.callback.state
            || url.searchParams.get('redirect_uri') !== s.callback.url
            || url.searchParams.get('code_challenge_method') !== 'S256' || !url.searchParams.get('code_challenge')) {
          throw new PluginError('Unsafe or repeated OAuth authorization redirect refused.', true);
        }
        s.opened = true;
        await shell.openExternal(url.href);
        checkAlive(s);
      },
      async invalidateCredentials(scope) {
        checkAlive(s);
        if (scope === 'tokens' || scope === 'all') { delete s.secret.tokens; delete s.secret.expiresAt; }
        if (scope === 'client' || scope === 'all') delete s.secret.clientInformation;
        await saveSecrets(s);
        // SDK normally retries invalid_client/invalid_grant. Never bypass an auth refusal.
        throw loginRequired();
      }
    };
  }

  function guardedFetch(s) {
    return async (input, init = {}) => {
      checkAlive(s);
      const url = endpoint(input instanceof Request ? input.url : String(input), true);
      const origin = new URL(s.profile.url).origin;
      if (url.protocol === 'http:' && url.origin !== origin) {
        throw (s.fatal = new PluginError('HTTP discovery is restricted to the configured loopback origin.'));
      }
      const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
      if (/^Bearer\s/i.test(headers.get('authorization') || '') && url.origin !== origin) {
        throw (s.fatal = new PluginError('Sending a bearer token to another origin is forbidden.', true));
      }
      const signal = AbortSignal.any([s.controller.signal, ...(init.signal ? [init.signal] : []), AbortSignal.timeout(REQUEST_MS)]);
      let response;
      try { response = await fetch(input, { ...init, headers, signal, redirect: 'manual', credentials: 'omit' }); }
      catch { checkAlive(s); throw new PluginError('Plugin network request failed or timed out.'); }
      const fail = async error => {
        s.fatal = error;
        await response.body?.cancel().catch(() => {});
        throw error;
      };
      // Deny ALL redirects, including same-origin ones: no bearer or token POST forwarding.
      if (response.status >= 300 && response.status < 400) return fail(new PluginError('HTTP redirects are not allowed. Configure the final endpoint URL.'));
      if (response.status === 403) return fail(new PluginError('Provider authorization was denied (HTTP 403). No retry was attempted.', true));
      if (response.status === 401) {
        if (s.profile.auth === 'oauth' && s.interactive && !s.challengeUsed && url.href === s.profile.url
            && !headers.has('authorization')) {
          s.challengeUsed = true; // One initial challenge, not a rejected bearer or re-authorization loop.
        } else return fail(loginRequired());
      }
      // OAuth endpoint failures must not trigger SDK refresh/registration retry fallbacks.
      if (!response.ok && init.method === 'POST' && url.href !== s.profile.url) {
        return fail(new PluginError('OAuth registration or token exchange was refused. Use personal token mode for pre-registered clients.', true));
      }
      const declared = Number(response.headers.get('content-length'));
      if (declared > MAX_RESPONSE) return fail(new PluginError('Provider response exceeds the 2 MiB limit.'));
      if (!response.body) return response;
      const isEvents = response.headers.get('content-type')?.split(';')[0] === 'text/event-stream';
      let bytes = 0;
      let line = 0;
      let event = 0;
      // Bound JSON bodies and individual SSE events without buffering a long-lived GET stream.
      const body = response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
          if (isEvents) {
            for (const byte of chunk) {
              event++;
              if (byte === 10) { if (line === 0) event = 0; line = 0; }
              else if (byte !== 13) line++;
              if (event > MAX_RESPONSE) throw new PluginError('Provider SSE event exceeds the 2 MiB limit.');
            }
          } else if ((bytes += chunk.byteLength) > MAX_RESPONSE) throw new PluginError('Provider response exceeds the 2 MiB limit.');
          controller.enqueue(chunk);
        }
      }));
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    };
  }

  function requestOptions(s, signal) {
    return { timeout: REQUEST_MS, maxTotalTimeout: REQUEST_MS, resetTimeoutOnProgress: false,
      signal: signal || s.controller.signal };
  }
  async function closeSession(s) {
    if (!s) return;
    s.controller.abort();
    s.callback?.cancel();
    s.verifier = undefined;
    clearTimeout(s.deadline);
    await s.client?.close().catch(() => {});
    await s.transport?.close().catch(() => {});
  }
  async function failSession(s, error) {
    if (s.profile.session !== s) return;
    const p = s.profile;
    p.session = undefined;
    const auth = error?.auth || error instanceof UnauthorizedError || error?.code === 401 || error?.code === 403;
    if (auth) p.enabled = false;
    status(p, auth ? 'disconnected' : 'error', errorText(error));
    await closeSession(s);
    if (auth) await persist();
  }
  async function attach(s) {
    checkAlive(s);
    const options = { fetch: guardedFetch(s), requestInit: { redirect: 'manual' },
      reconnectionOptions: { maxRetries: 0, initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1 } };
    if (s.profile.auth === 'oauth') options.authProvider = s.provider;
    if (s.profile.auth === 'token') options.requestInit.headers = { Authorization: `Bearer ${s.secret.token}` };
    s.transport = new StreamableHTTPClientTransport(new URL(s.profile.url), options);
    const client = new Client({ name: 'byte-ai', version: app.getVersion() }, {
      capabilities: {}, jsonSchemaValidator: { getValidator: schemaValidator }
    });
    s.client = client;
    client.onclose = () => {
      if (s.profile.status === 'connected' && s.profile.session === s) {
        void failSession(s, new PluginError('Plugin connection closed. Click Connect to reconnect.')).catch(() => {});
      }
    };
    client.onerror = error => {
      if (s.profile.status === 'connected' && s.profile.session === s) void failSession(s, s.fatal || error).catch(() => {});
    };
    client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
      s.profile.catalog.clear();
      s.catalogVersion++;
      broadcast();
    });
    await client.connect(s.transport, requestOptions(s));
    checkAlive(s);
  }
  async function refresh(s) {
    if (s.refreshing) return s.refreshing;
    s.refreshing = (async () => {
      checkAlive(s);
      s.profile.catalog.clear();
      const version = s.catalogVersion;
      const catalog = new Map();
      const cursors = new Set();
      let cursor;
      let size = 0;
      // Pagination has a total deadline as well as per-request SDK timeouts.
      const signal = AbortSignal.any([s.controller.signal, AbortSignal.timeout(REQUEST_MS)]);
      for (let page = 0; page < MAX_TOOLS; page++) {
        const result = await s.client.listTools(cursor ? { cursor } : undefined, requestOptions(s, signal));
        checkAlive(s);
        for (const tool of result.tools) {
          if (catalog.size >= MAX_TOOLS) throw new PluginError('Provider catalog exceeds the 200 tool limit.');
          if (catalog.has(tool.name) || !tool.name || tool.name.length > 256) throw new PluginError('Provider returned invalid or duplicate tool names.');
          size += Buffer.byteLength(boundedJSON(tool, MAX_CATALOG, 'Tool metadata is too large.'));
          if (size > MAX_CATALOG) throw new PluginError('Provider catalog exceeds the 1 MiB limit.');
          const input = schemaValidator(tool.inputSchema);
          const output = tool.outputSchema ? schemaValidator(tool.outputSchema) : undefined;
          catalog.set(tool.name, { tool, input, output });
        }
        cursor = result.nextCursor;
        if (!cursor) break;
        if (cursor.length > 4096 || cursors.has(cursor) || page === MAX_TOOLS - 1 || catalog.size === MAX_TOOLS) {
          throw new PluginError('Provider pagination exceeds the catalog limit or repeats a cursor.');
        }
        cursors.add(cursor);
      }
      if (version !== s.catalogVersion) throw new PluginError('Provider tools changed while listing. Try again.');
      checkAlive(s);
      s.profile.catalog = catalog;
      broadcast();
    })();
    try { await s.refreshing; } finally { s.refreshing = undefined; }
  }
  async function start(p, explicit) {
    p.attempted = true;
    const previous = p.session;
    p.session = undefined;
    const s = { profile: p, controller: new AbortController(), interactive: explicit,
      catalogVersion: 0, challengeUsed: false, secret: undefined };
    p.session = s;
    status(p, 'connecting');
    try {
      await closeSession(previous);
      checkAlive(s);
      s.secret = secrets(p);
      if (p.auth !== 'none') secureStorage();
      if (p.auth === 'token' && !s.secret.token) throw new PluginError('Supply a personal token to connect.', true);
      if (p.auth === 'oauth') {
        if (s.secret.expiresAt && s.secret.expiresAt <= Date.now() + 10000) {
          if (!explicit) throw loginRequired();
          delete s.secret.tokens;
          delete s.secret.expiresAt;
        }
        if (!explicit && !s.secret.tokens) throw loginRequired();
        if (explicit) await callbackServer(s);
        s.provider = provider(s);
      }
      s.deadline = setTimeout(() => { s.fatal = new PluginError('Plugin connection timed out.'); s.controller.abort(); }, CONNECT_MS);
      try { await attach(s); }
      catch (error) {
        if (!(error instanceof UnauthorizedError) || !s.opened || !s.callback || s.fatal) throw error;
        const callback = await s.callback.result;
        if (callback.error) throw callback.error;
        checkAlive(s);
        await s.transport.finishAuth(callback.code);
        s.challengeUsed = true;
        await s.client.close();
        await attach(s);
      }
      // No automatic browser, refresh, upscope, or tool-write replay after initialize.
      s.interactive = false;
      s.callback?.cancel();
      s.verifier = undefined;
      await refresh(s);
      checkAlive(s);
      clearTimeout(s.deadline);
      p.enabled = true;
      await persist();
      checkAlive(s);
      status(p, 'connected');
      return { ok: true, plugin: summary(p) };
    } catch (error) {
      const actual = s.fatal || error;
      await failSession(s, actual).catch(() => {});
      return { ok: false, error: errorText(actual), plugin: summary(p) };
    }
  }

  return {
    async list() {
      await load();
      const reconnects = [];
      for (const p of profiles.values()) {
        if (p.enabled && !p.attempted) { p.task = start(p, false); reconnects.push(p.task); }
      }
      await Promise.all(reconnects);
      return summaries();
    },
    async connect(config) {
      try {
        const data = validate(config);
        const version = (connectVersions.get(data.id) || 0) + 1;
        connectVersions.set(data.id, version);
        const current = () => { if (disposed || connectVersions.get(data.id) !== version) throw cancelled(); };
        if (config.token !== undefined && (data.auth !== 'token' || typeof config.token !== 'string'
            || !config.token || config.token.length > 16384 || /[\s\u0000-\u001f\u007f]/.test(config.token))) {
          throw new PluginError('Supply a valid personal token only in token mode.');
        }
        if (data.auth !== 'none') secureStorage();
        await load();
        current();
        let p = profiles.get(data.id);
        if (!p && profiles.size >= 100) throw new PluginError('The 100 plugin profile limit has been reached.');
        const old = p?.session;
        if (p) p.session = undefined;
        await closeSession(old);
        current();
        const same = p && p.url === data.url && p.auth === data.auth;
        p = { ...data, enabled: true, status: 'disconnected', error: '', catalog: new Map(),
          secret: same ? p.secret : undefined, encrypted: same ? p.encrypted : undefined, attempted: true };
        profiles.set(p.id, p);
        if (config.token !== undefined) {
          p.secret = { token: config.token };
          rememberSecrets(p.secret);
          // Encrypt before even the metadata write or first network request.
          const temporary = { profile: p, secret: p.secret, controller: new AbortController() };
          p.session = temporary;
          await saveSecrets(temporary);
          current();
          p.session = undefined;
        }
        await persist();
        current();
        p.task = start(p, true);
        return await p.task;
      } catch (error) { return { ok: false, error: errorText(error) }; }
    },
    async disconnect(id) {
      try {
        const wasConnecting = connectVersions.has(id);
        connectVersions.set(id, (connectVersions.get(id) || 0) + 1);
        await load();
        const p = profiles.get(id);
        if (!p) {
          if (wasConnecting) return { ok: true };
          throw new PluginError('Unknown plugin id.');
        }
        p.enabled = false;
        p.attempted = true;
        const old = p.session;
        p.session = undefined;
        status(p, 'disconnected');
        await closeSession(old);
        await persist();
        return { ok: true, plugin: summary(p) };
      } catch (error) { return { ok: false, error: errorText(error) }; }
    },
    async tools(id) {
      try {
        await load();
        const selected = [...profiles.values()].filter(p => p.status === 'connected' && (id === undefined || p.id === id));
        const grouped = Object.create(null);
        for (const p of selected) {
          const s = p.session;
          try { await refresh(s); }
          catch (error) { await failSession(s, s.fatal || error); throw error; }
          grouped[p.id] = [...p.catalog.values()].map(({ tool }) => ({ name: tool.name,
            description: tool.description || '', inputSchema: tool.inputSchema }));
        }
        return { ok: true, result: redact(JSON.stringify(grouped)) };
      } catch (error) { return { ok: false, error: errorText(error) }; }
    },
    async call(config) {
      let s;
      try {
        await load();
        const p = profiles.get(config?.id);
        if (!p || p.status !== 'connected' || !p.session) throw new PluginError('Plugin is not connected.');
        s = p.session;
        if (typeof config.tool !== 'string') throw new PluginError('Specify an advertised tool name.');
        // Re-list immediately before dispatch. Never execute an arbitrary server method/name.
        await refresh(s);
        const entry = p.catalog.get(config.tool);
        if (!entry) throw new PluginError('Tool is not present in the latest provider catalog.');
        if (entry.tool.execution?.taskSupport === 'required') throw new PluginError('Task-only tools are not supported.');
        const args = config.arguments ?? {};
        boundedJSON(args, 256 * 1024, 'Tool arguments exceed the size limit or are not JSON.');
        if (!args || Array.isArray(args) || typeof args !== 'object' || !entry.input(args).valid) {
          throw new PluginError('Tool arguments do not match its input schema.');
        }
        checkAlive(s);
        const result = await s.client.callTool({ name: config.tool, arguments: args }, undefined, requestOptions(s));
        checkAlive(s);
        // SDK listTools replaces its output cache on each page; retain validation for ALL pages.
        if (!result.isError && entry.output && (!result.structuredContent || !entry.output(result.structuredContent).valid)) {
          throw new PluginError('Tool result does not match its output schema.');
        }
        const text = redact(JSON.stringify(result));
        const output = text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT - 14)}\n[truncated]` : text;
        return result.isError ? { ok: false, result: output, error: 'Provider reported a tool error.' } : { ok: true, result: output };
      } catch (error) {
        if (s && (s.fatal || error?.auth || error instanceof UnauthorizedError || !(error instanceof PluginError))) {
          await failSession(s, s.fatal || error).catch(() => {});
        }
        return { ok: false, error: errorText(s?.fatal || error) };
      }
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      const pending = [];
      for (const p of profiles.values()) {
        const s = p.session;
        p.session = undefined;
        status(p, 'disconnected');
        pending.push(closeSession(s));
        if (p.task) pending.push(p.task);
      }
      await Promise.allSettled(pending);
      await writes.catch(() => {});
      for (const p of profiles.values()) p.secret = undefined;
      redactions.clear();
    }
  };
}

module.exports = { createPluginManager };
