'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_ITEMS = 64;
const MAX_NAME = 80;
const MAX_BODY = 8000;
const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;

function validItem(x) {
  return !!x && typeof x === 'object' && !Array.isArray(x) &&
    typeof x.id === 'string' && ID_RE.test(x.id) &&
    typeof x.name === 'string' && x.name.trim().length > 0 && x.name.length <= MAX_NAME &&
    typeof x.body === 'string' && x.body.length <= MAX_BODY &&
    typeof x.enabled === 'boolean' && typeof x.custom === 'boolean';
}

function createSkillStore({ app, getWindow }) {
  const file = path.join(app.getPath('userData'), 'skills.json');
  let items = [];
  try {
    if (fs.existsSync(file)) {
      if (fs.statSync(file).size > 1024 * 1024) throw new Error('Stored skills are too large.');
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!raw || raw.version !== 1 || !Array.isArray(raw.items)) throw new Error('Invalid stored skills schema.');
      const seen = new Set();
      items = raw.items.filter(x => validItem(x) && !seen.has(x.id) && seen.add(x.id)).slice(0, MAX_ITEMS);
    }
  } catch {
    items = [];
  }

  function publish() {
    try {
      const window = getWindow();
      if (window && !window.isDestroyed?.() && !window.webContents.isDestroyed?.()) {
        window.webContents.send('skills:state', list());
      }
    } catch { /* closing windows must not break persistence */ }
  }
  function persist() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${crypto.randomBytes(12).toString('hex')}.tmp`;
    let owned = false;
    try {
      const fd = fs.openSync(temporary, 'wx', 0o600);
      owned = true;
      try { fs.writeFileSync(fd, JSON.stringify({ version: 1, items })); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      fs.renameSync(temporary, file);
      owned = false;
    } finally {
      if (owned) fs.unlinkSync(temporary);
    }
    publish();
  }
  function list() {
    return items.map(x => ({ ...x }));
  }
  function save(input) {
    if (!input || typeof input !== 'object') throw new Error('Invalid skill.');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const body = typeof input.body === 'string' ? input.body : '';
    if (!name || name.length > MAX_NAME) throw new Error('Skill name must be 1-80 characters.');
    if (!body.trim() || body.length > MAX_BODY) throw new Error('Skill instructions must be 1-8000 characters.');
    const existing = typeof input.id === 'string' ? items.find(x => x.id === input.id) : undefined;
    if (typeof input.id === 'string' && !ID_RE.test(input.id)) throw new Error('Invalid skill id.');
    if (existing) {
      existing.name = name;
      existing.body = body;
    } else {
      if (items.length >= MAX_ITEMS) throw new Error('Too many installed skills (maximum 64).');
      const id = typeof input.id === 'string' && input.id ? input.id : `custom-${crypto.randomUUID()}`;
      if (items.some(x => x.id === id)) throw new Error('Skill id already exists.');
      items.push({ id, name, body, enabled: true, custom: input.custom === true });
    }
    persist();
    return list();
  }
  function setEnabled(id, enabled) {
    const item = items.find(x => x.id === id);
    if (!item) throw new Error('Unknown skill.');
    item.enabled = enabled === true;
    persist();
    return list();
  }
  function remove(id) {
    const next = items.filter(x => x.id !== id);
    if (next.length === items.length) throw new Error('Unknown skill.');
    items = next;
    persist();
    return list();
  }
  return { list, save, setEnabled, remove };
}

module.exports = { createSkillStore };