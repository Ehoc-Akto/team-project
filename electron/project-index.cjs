"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");

const CACHE_MS = 5000;
const DIRECTORY_LIMIT = 1000;
const TREE_LIMIT = 500;
const COLORS = new Set(["red", "orange", "yellow", "green", "black"]);

function invalid(message) {
  return Object.assign(new Error(message), { code: "EINVAL" });
}

function excluded(name) {
  return /^(?:\.git$|node_modules$|\.verify|\.vite-env$|\.env|credentials|secret)/i.test(name);
}

function within(root, target) {
  const relative = path.relative(root, target);
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`));
}

function rootPath(root) {
  if (typeof root !== "string" || !root.trim() || root.includes("\0")) {
    throw invalid("A nonempty project root is required.");
  }
  return path.resolve(root);
}

function relativePath(value, allowRoot = false) {
  if (typeof value !== "string" || value.includes("\0") || value.includes(":")) {
    throw invalid("Expected a relative project path.");
  }
  if (path.isAbsolute(value) || path.win32.isAbsolute(value)) {
    throw invalid("Absolute project paths are not allowed.");
  }
  const segments = value.replace(/\\/g, "/").split("/");
  if (segments.some((part) => part === ".." || (part !== "." && /[. ]$/.test(part)))) {
    throw invalid("Traversal and ambiguous path components are not allowed.");
  }
  const parts = segments.filter((part) => part && part !== ".");
  if ((!allowRoot && !parts.length) || parts.some(excluded)) {
    throw invalid("This project path is not available.");
  }
  return parts.join("/");
}

function copyRoles(roles) {
  return Object.fromEntries(Object.entries(roles).map(([name, role]) => [name, { ...role }]));
}

function validateRole(role) {
  if (!role || typeof role !== "object" || !COLORS.has(role.importance) ||
      typeof role.reason !== "string" || !role.reason.trim() || role.reason.length > 400) {
    throw invalid("Each role needs an allowed importance and a nonempty reason of at most 400 characters.");
  }
}

function createProjectIndex({ app, getWindow }) {
  const directories = new Map();
  const aliases = new Map();
  const writes = new Map();

  async function resolveRoot(root) {
    const requested = rootPath(root);
    const real = await fs.realpath(requested);
    if (!(await fs.stat(real)).isDirectory()) {
      throw Object.assign(new Error("Project root is not a directory."), { code: "ENOTDIR" });
    }
    aliases.set(requested, real);
    return real;
  }

  // Check every component, not just the leaf: even in-root symlink aliases are excluded.
  async function resolveEntry(realroot, relative, directory) {
    const rootStat = await fs.lstat(realroot);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory() || await fs.realpath(realroot) !== realroot) {
      throw invalid("Project root changed while being indexed.");
    }
    let target = realroot;
    const parts = relative ? relative.split("/") : [];
    for (let i = 0; i < parts.length; i++) {
      target = path.join(target, parts[i]);
      const stat = await fs.lstat(target);
      if (stat.isSymbolicLink()) throw invalid("Symbolic links are not available in the project index.");
      const needsDirectory = i < parts.length - 1 || directory;
      if (needsDirectory ? !stat.isDirectory() : !stat.isFile()) {
        throw invalid(needsDirectory ? "Expected a directory." : "Expected a regular file.");
      }
      const real = await fs.realpath(target);
      if (!within(realroot, real)) throw invalid("Project path escapes its real root.");
      relativePath(path.relative(realroot, real), true);
      target = real;
    }
    return target;
  }

  async function list(root, dir = "", refresh = false) {
    const relative = relativePath(dir, true);
    const realroot = await resolveRoot(root);
    const target = await resolveEntry(realroot, relative, true);
    let cache = directories.get(realroot);
    if (!cache) directories.set(realroot, cache = new Map());
    let entry = cache.get(relative);
    if (refresh || !entry || entry.expires <= Date.now()) {
      entry = { expires: Infinity, promise: null };
      cache.set(relative, entry);
      entry.promise = (async () => {
        // Dirents avoid per-child stats and never open children or read file contents.
        const rows = await fs.readdir(target, { withFileTypes: true });
        // Do not return an outside directory's contents after a persistent symlink swap.
        if (await resolveEntry(realroot, relative, true) !== target) {
          throw invalid("Project directory changed while being listed.");
        }
        const visible = rows.filter((row) => !excluded(row.name) && !row.isSymbolicLink() &&
          (row.isDirectory() || row.isFile()));
        visible.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
        const result = {
          entries: visible.slice(0, DIRECTORY_LIMIT).map((row) => ({
            p: relative ? `${relative}/${row.name}` : row.name,
            d: row.isDirectory(),
          })),
          truncated: visible.length > DIRECTORY_LIMIT,
        };
        entry.expires = Date.now() + CACHE_MS;
        return result;
      })();
    }
    try {
      const result = await entry.promise;
      return { entries: result.entries.map((row) => ({ ...row })), truncated: result.truncated };
    } catch (error) {
      if (cache.get(relative) === entry) cache.delete(relative);
      throw error;
    }
  }

  async function tree(root, depth = 4) {
    const maxDepth = Math.min(6, Math.max(1, Math.floor(Number(depth) || 4)));
    const rows = [];
    let truncated = false;
    async function walk(dir, level) {
      const listing = await list(root, dir);
      truncated ||= listing.truncated;
      for (const row of listing.entries) {
        if (rows.length >= TREE_LIMIT) { truncated = true; break; }
        rows.push(row);
        if (row.d) {
          // A boundary directory is conservatively truncated; do not probe its children.
          if (level >= maxDepth || rows.length >= TREE_LIMIT) truncated = true;
          else await walk(row.p, level + 1);
        }
      }
    }
    await walk("", 1);
    const lines = rows.map(({ p, d }) => {
      const parts = p.split("/");
      return `${"  ".repeat(parts.length - 1)}${parts.at(-1)}${d ? "/" : ""}`;
    });
    return { ok: true, result: lines.join("\n") || "(пусто)", tree: rows, truncated };
  }

  async function roleFile(realroot, create = false) {
    const userData = app.getPath("userData");
    if (typeof userData !== "string" || !path.isAbsolute(userData)) {
      throw invalid("app.userData must be an absolute directory.");
    }
    if (within(realroot, path.join(userData, "project-roles"))) {
      throw invalid("Role storage must be outside the project source.");
    }
    // userData may not exist on first launch. Resolve its existing ancestor before
    // creating anything, so a parent junction cannot redirect writes into the project.
    let ancestor = path.resolve(userData);
    const missing = [];
    let realData;
    for (;;) {
      try {
        realData = path.join(await fs.realpath(ancestor), ...missing);
        break;
      } catch (error) {
        const parent = path.dirname(ancestor);
        if (error.code !== "ENOENT" || parent === ancestor) throw error;
        missing.unshift(path.basename(ancestor));
        ancestor = parent;
      }
    }
    const folder = path.join(realData, "project-roles");
    if (within(realroot, folder)) throw invalid("Role storage must be outside the project source.");
    if (create) await fs.mkdir(folder, { recursive: true });
    const stat = await fs.lstat(folder);
    if (stat.isSymbolicLink() || !stat.isDirectory() || await fs.realpath(folder) !== folder) {
      throw invalid("Role storage must be a real directory under app.userData.");
    }
    return path.join(folder, `${createHash("sha256").update(realroot).digest("hex")}.json`);
  }

  async function readRoles(realroot) {
    let text;
    try {
      const file = await roleFile(realroot);
      const stat = await fs.lstat(file);
      if (stat.isSymbolicLink() || !stat.isFile()) throw invalid("Role storage must be a regular file.");
      text = await fs.readFile(file, "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return {};
      throw error;
    }
    const roles = JSON.parse(text);
    if (!roles || typeof roles !== "object" || Array.isArray(roles)) throw invalid("Invalid stored role map.");
    for (const [name, role] of Object.entries(roles)) {
      if (relativePath(name) !== name) throw invalid("Invalid stored role path.");
      validateRole(role);
      if (typeof role.updatedAt !== "number" || !Number.isFinite(role.updatedAt) || role.updatedAt < 0) {
        throw invalid("Invalid stored role timestamp.");
      }
    }
    return copyRoles(roles);
  }

  async function getRoles(root) {
    // Missing entries stay unknown; neither listing nor reading files assigns a color.
    return readRoles(await resolveRoot(root));
  }

  async function saveRoles(realroot, roles) {
    const file = await roleFile(realroot, true);
    const temporary = `${file}.${randomUUID()}.tmp`;
    let handle;
    try {
      handle = await fs.open(temporary, "wx", 0o600);
      await handle.writeFile(JSON.stringify(roles, null, 2), "utf8");
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temporary, file);
    } finally {
      if (handle) await handle.close();
      await fs.rm(temporary, { force: true });
    }
  }

  async function reportRoles(root, files) {
    rootPath(root);
    if (!Array.isArray(files) || files.length > 200) throw invalid("Expected an array of at most 200 role reports.");
    // Snapshot and validate the complete input before awaiting or touching storage.
    const batch = Array.from(files, (file) => {
      validateRole(file);
      return { path: relativePath(file.path), importance: file.importance, reason: file.reason.trim() };
    });
    const realroot = await resolveRoot(root);
    const previous = writes.get(realroot) || Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      for (const file of batch) await resolveEntry(realroot, file.path, false);
      const stored = await readRoles(realroot);
      const updatedAt = Date.now();
      const roles = Object.fromEntries([
        ...Object.entries(stored),
        ...batch.map(({ path: name, importance, reason }) => [name, { importance, reason, updatedAt }]),
      ]);
      if (batch.length) await saveRoles(realroot, roles);
      try {
        const window = getWindow?.();
        if (window && !window.isDestroyed?.() && window.webContents && !window.webContents.isDestroyed?.()) {
          window.webContents.send("project:roles", { root, roles: copyRoles(roles) });
        }
      } catch {
        // The renderer may close after persistence; the committed report still succeeded.
      }
      return { ok: true, result: `Updated ${batch.length} file role(s).`, roles };
    });
    writes.set(realroot, operation);
    try {
      return await operation;
    } finally {
      if (writes.get(realroot) === operation) writes.delete(realroot);
    }
  }

  function invalidate(root) {
    const requested = rootPath(root);
    directories.delete(aliases.get(requested) || requested);
  }

  return { list, tree, getRoles, reportRoles, invalidate };
}

module.exports = { createProjectIndex };
