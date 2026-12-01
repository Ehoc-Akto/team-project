const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const MAX_ARCHIVE = 128 * 1024 * 1024;
const MAX_READ = 8 * 1024 * 1024;
const MAX_EXTRACT = 64 * 1024 * 1024;
const MAX_EXTRACT_ALL = 256 * 1024 * 1024;
const MAX_ENTRIES = 4000;

const IMAGE_MIME = {
  ".png": "image/png", ".apng": "image/apng", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".cur": "image/x-icon", ".bmp": "image/bmp", ".avif": "image/avif",
  ".tif": "image/tiff", ".tiff": "image/tiff",
};

function readBuf(file) {
  const stat = fs.statSync(file);
  if (!stat.isFile()) throw new Error("Это не файл.");
  if (stat.size > MAX_ARCHIVE) throw new Error("Архив больше 128 МБ.");
  return fs.readFileSync(file);
}

function zipEntries(buf) {
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Повреждённый ZIP: не найден конец каталога.");
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count && n < MAX_ENTRIES; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const size = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
    if (size === 0xffffffff || compSize === 0xffffffff || localOff === 0xffffffff) {
      throw new Error("ZIP64 не поддерживается.");
    }
    entries.push({ p: name.replace(/\\/g, "/"), size, dir: name.endsWith("/"), method, compSize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function zipData(buf, entry) {
  const o = entry.localOff;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== 0x04034b50) throw new Error("Повреждённая запись ZIP.");
  const nameLen = buf.readUInt16LE(o + 26);
  const extraLen = buf.readUInt16LE(o + 28);
  const start = o + 30 + nameLen + extraLen;
  const raw = buf.subarray(start, start + entry.compSize);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: MAX_EXTRACT });
  throw new Error("Метод сжатия ZIP не поддерживается.");
}

function tarEntries(buf) {
  const entries = [];
  let off = 0;
  let longName = null;
  while (off + 512 <= buf.length && entries.length < MAX_ENTRIES) {
    const header = buf.subarray(off, off + 512);
    if (header.every(b => b === 0)) break;
    const rawName = header.toString("utf8", 0, 100).replace(/\0.*$/, "");
    const sizeField = header.toString("ascii", 124, 136).replace(/\0.*$/, "").trim();
    const size = parseInt(sizeField, 8) || 0;
    const type = String.fromCharCode(header[156]);
    const prefix = header.toString("utf8", 345, 500).replace(/\0.*$/, "");
    const dataOff = off + 512;
    const nextOff = dataOff + Math.ceil(size / 512) * 512;
    if (type === "L") {
      longName = buf.toString("utf8", dataOff, dataOff + size).replace(/\0.*$/, "");
      off = nextOff;
      continue;
    }
    const name = longName || ((prefix ? prefix + "/" : "") + rawName);
    longName = null;
    if (!name) break;
    if (type === "0" || type === "\0" || type === "7") {
      entries.push({ p: name.replace(/\\/g, "/"), size, dir: false, dataOff });
    } else if (type === "5") {
      entries.push({ p: name.replace(/\\/g, "/"), size: 0, dir: true, dataOff });
    }
    off = nextOff;
  }
  return entries;
}

function openArchive(file) {
  const buf = readBuf(file);
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) {
    return { kind: "zip", buf, entries: zipEntries(buf) };
  }
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const out = zlib.gunzipSync(buf, { maxOutputLength: MAX_ARCHIVE * 2 });
    if (out.length > 262 && out.toString("ascii", 257, 262) === "ustar") {
      return { kind: "tar.gz", buf: out, entries: tarEntries(out) };
    }
    const name = path.basename(file).replace(/\.gz$/i, "") || "data";
    return { kind: "gz", buf: out, entries: [{ p: name, size: out.length, dir: false, dataOff: 0 }] };
  }
  if (buf.length > 262 && buf.toString("ascii", 257, 262) === "ustar") {
    return { kind: "tar", buf, entries: tarEntries(buf) };
  }
  throw new Error("Формат архива не поддерживается. Откройте ZIP, TAR, TAR.GZ или GZ.");
}

function entryData(arc, entry) {
  if (entry.dir) throw new Error("Это папка внутри архива.");
  const data = arc.kind === "zip" ? zipData(arc.buf, entry) : arc.buf.subarray(entry.dataOff, entry.dataOff + entry.size);
  return data;
}

function findEntry(arc, entryPath) {
  const want = String(entryPath || "").replace(/\\/g, "/");
  const entry = arc.entries.find(e => e.p === want);
  if (!entry) throw new Error("Запись не найдена в архиве.");
  return entry;
}

function safeJoin(dest, entryPath) {
  const parts = String(entryPath).replace(/\\/g, "/").split("/").filter(p => p && p !== "." && p !== "..");
  if (!parts.length) throw new Error("Некорректное имя записи.");
  const root = path.resolve(dest);
  const joined = path.join(root, ...parts);
  if (joined !== root && !joined.startsWith(root + path.sep)) throw new Error("Некорректный путь записи.");
  return joined;
}

function listArchive(file) {
  const arc = openArchive(file);
  return { kind: arc.kind, entries: arc.entries.map(e => ({ p: e.p, size: e.size, dir: e.dir })) };
}

function readArchiveEntry(file, entryPath) {
  const arc = openArchive(file);
  const entry = findEntry(arc, entryPath);
  if (entry.size > MAX_READ) throw new Error("Запись больше 8 МБ — просмотр недоступен.");
  const data = entryData(arc, entry);
  const mime = IMAGE_MIME[path.extname(entry.p).toLowerCase()];
  if (mime) return { dataUrl: `data:${mime};base64,${data.toString("base64")}`, size: data.length, mime };
  if (data.includes(0)) throw new Error("Запись не текстовая. Извлеките её, чтобы открыть.");
  return { content: data.toString("utf8") };
}

function extractArchiveEntry(file, entryPath, destDir) {
  const arc = openArchive(file);
  const entry = findEntry(arc, entryPath);
  if (entry.size > MAX_EXTRACT) throw new Error("Запись больше 64 МБ.");
  const data = entryData(arc, entry);
  const dest = safeJoin(destDir, entry.p);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, data);
  return { path: dest, size: data.length };
}

function extractArchiveAll(file, destDir) {
  const arc = openArchive(file);
  let count = 0;
  let bytes = 0;
  for (const entry of arc.entries) {
    if (entry.dir) continue;
    if (count >= 2000) throw new Error("Слишком много записей для распаковки.");
    if (entry.size > MAX_EXTRACT) continue;
    if (bytes + entry.size > MAX_EXTRACT_ALL) throw new Error("Распаковка превысила бы 256 МБ.");
    const data = entryData(arc, entry);
    const dest = safeJoin(destDir, entry.p);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
    count++;
    bytes += data.length;
  }
  return { count, bytes };
}

module.exports = { listArchive, readArchiveEntry, extractArchiveEntry, extractArchiveAll };