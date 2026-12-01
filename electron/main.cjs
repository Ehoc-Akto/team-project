const { app, BrowserWindow, ipcMain, dialog, shell, net: electronNet, session, Tray, Menu, nativeImage } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const zlib = require("node:zlib");
const { exec } = require("node:child_process");
const os = require("node:os");
const { createProjectIndex } = require("./project-index.cjs");
const { createUpdater } = require("./updates.cjs");
const { createPluginManager } = require("./plugins.cjs");
const { createSkillStore } = require("./skills.cjs");
const archives = require("./archives.cjs");
let projectIndex;
let updater;
let plugins;
let skills;
// Official update channel; users never configure it themselves.
const BAKED_UPDATE_FEED = "https://www.dropbox.com/scl/fi/lnxg2g373xawtx8kp7e9h/update.json?rlkey=pc81hdlu1xf8ibe4efuuvw2qm&st=necvo68l&dl=0";
let agentBusy = false;
let activeTools = 0;

const PORT = 8080;
const HOST = "127.0.0.1";
const API = `http://${HOST}:${PORT}`;

let mainWindow = null;
let tray = null;
let forceQuit = false;
let trayCfg = { closeToTray: true, minimizeToTray: false, lang: "ru" };
const TRAY_LABELS = {
  ru: { open: "Открыть Byte AI", quit: "Выход" },
  en: { open: "Open Byte AI", quit: "Quit" },
  de: { open: "Byte AI öffnen", quit: "Beenden" },
  zh: { open: "打开 Byte AI", quit: "退出" },
};
// The local model and llama.cpp runtime are no longer shipped with the app.
// The interface stays fully functional; chat generation is disabled until an
// inference provider is configured. This keeps the installer small.
const AI_AVAILABLE = false;
let serverReady = false;
let serverConfig = { ctx: 4096, threads: 4 };
const streams = new Map();

function trusted(event) {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents && event.senderFrame === mainWindow.webContents.mainFrame;
}
function handleApp(channel, handler) {
  ipcMain.handle(channel, (event, payload) => {
    if (!trusted(event)) throw new Error("Untrusted application frame.");
    return handler(payload);
  });
}
function onApp(channel, handler) {
  ipcMain.on(channel, (event, payload) => {
    if (trusted(event)) handler(event, payload);
  });
}

function broadcastStatus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("server:status", { ready: serverReady, port: PORT, ai: AI_AVAILABLE });
  }
}

function ensureServer() {
  serverReady = false;
  broadcastStatus();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 860,
    minHeight: 600,
    title: "Byte AI",
    frame: false,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.webContents.on("did-finish-load", broadcastStatus);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.on("close", (event) => {
    if (!forceQuit && trayCfg.closeToTray) {
      event.preventDefault();
      ensureTray();
      mainWindow.hide();
    }
  });
  mainWindow.on("minimize", () => {
    if (trayCfg.minimizeToTray) mainWindow.hide();
  });
}

function trayLabels() {
  return TRAY_LABELS[trayCfg.lang] || TRAY_LABELS.ru;
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function buildTrayMenu() {
  const l = trayLabels();
  return Menu.buildFromTemplate([
    { label: l.open, click: showWindow },
    { type: "separator" },
    {
      label: l.quit,
      click: () => {
        forceQuit = true;
        app.quit();
      },
    },
  ]);
}

function ensureTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "..", "icon.ico")));
  tray.setToolTip("Byte AI");
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", showWindow);
}

onApp("tray:configure", (_event, cfg) => {
  trayCfg = {
    closeToTray: cfg?.closeToTray !== false,
    minimizeToTray: cfg?.minimizeToTray === true,
    lang: TRAY_LABELS[cfg?.lang] ? cfg.lang : "ru",
  };
  if (trayCfg.closeToTray || trayCfg.minimizeToTray) ensureTray();
  else if (tray) {
    tray.destroy();
    tray = null;
  }
  if (tray) tray.setContextMenu(buildTrayMenu());
});

handleApp("server:status", () => ({ ready: serverReady, port: PORT, ai: AI_AVAILABLE }));

onApp("server:configure", (_event, cfg) => {
  const ctx = [2048, 4096, 8192].includes(cfg?.ctx) ? cfg.ctx : serverConfig.ctx;
  const threads = [2, 4, 8].includes(cfg?.threads) ? cfg.threads : serverConfig.threads;
  serverConfig = { ctx, threads };
});

onApp("window:minimize", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (trayCfg.minimizeToTray) {
    ensureTray();
    mainWindow.hide();
  } else mainWindow.minimize();
});
onApp("window:maximize", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
onApp("window:close", () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
});

function threadsFile() {
  return path.join(app.getPath("userData"), "threads.json");
}

function readProjects() {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "projects.json"), "utf8"));
    return Array.isArray(rows) ? rows.filter(p => p && typeof p.path === "string" && typeof p.name === "string") : [];
  } catch {
    return [];
  }
}

function projectsFile() {
  return path.join(app.getPath("userData"), "projects.json");
}

function saveJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".tmp", JSON.stringify(value), "utf8");
  fs.renameSync(file + ".tmp", file);
}

handleApp("projects:load", () => readProjects());
handleApp("projects:save", (projects) => {
  if (!Array.isArray(projects)) return false;
  const rows = projects
    .filter(p => p && typeof p.path === "string" && typeof p.name === "string")
    .map(p => ({ path: p.path, name: p.name.slice(0, 80), ...(typeof p.color === "string" ? { color: p.color } : {}) }));
  saveJson(projectsFile(), rows);
  return true;
});
handleApp("projects:open", async (folder) => {
  if (typeof folder !== "string" || !readProjects().some(p => p.path === folder)) return false;
  try { if (!fs.statSync(folder).isDirectory()) return false; } catch { return false; }
  const error = await shell.openPath(folder);
  return error === "";
});
handleApp("projects:choose", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Выбери папку проекта", properties: ["openDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const folder = fs.realpathSync(result.filePaths[0]);
  const project = { path: folder, name: path.basename(folder) || folder };
  const projects = readProjects().filter(p => p.path.toLowerCase() !== folder.toLowerCase());
  saveJson(path.join(app.getPath("userData"), "projects.json"), [project, ...projects]);
  return project;
});

const CODE_EXTENSIONS = new Set([".py", ".js", ".ts", ".tsx", ".jsx", ".css", ".html", ".json", ".rs", ".cs", ".sql", ".toml", ".yaml", ".yml", ".java", ".cpp", ".h", ".c", ".go", ".rb", ".php", ".sh", ".bat", ".ps1", ".xml", ".ini", ".cfg"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".ico"]);
const SECRET_RE = /(^|[\\/])(\.env[^\\/]*|\.git|node_modules|credentials[^\\/]*|secrets?[^\\/]*)([\\/]|$)/i;

function kindForExt(ext) {
  if (IMAGE_EXTENSIONS.has(ext)) return "image";
  if (ext === ".pdf") return "pdf";
  if (ext === ".docx") return "doc";
  if (ext === ".xlsx") return "sheet";
  if (CODE_EXTENSIONS.has(ext)) return "code";
  if ([".txt", ".md", ".csv", ".log"].includes(ext)) return "text";
  return "other";
}

function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return {};
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < count; i++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const compSize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString("utf8", off + 46, off + 46 + nameLen);
    if (localOff + 30 <= buf.length) {
      const lNameLen = buf.readUInt16LE(localOff + 26);
      const lExtraLen = buf.readUInt16LE(localOff + 28);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(start, start + compSize);
      try { out[name] = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data); } catch { /* skip */ }
    }
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

function xmlText(s) {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function docxText(buf) {
  const xml = readZip(buf)["word/document.xml"];
  if (!xml) return "";
  return xmlText(xml.toString("utf8").replace(/<\/w:p>/g, "\n")).trim();
}

function xlsxText(buf) {
  const zip = readZip(buf);
  const shared = [];
  const ss = zip["xl/sharedStrings.xml"];
  if (ss) {
    const siRe = /<si>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(ss.toString("utf8")))) shared.push(xmlText(m[1].replace(/<\/t>/g, "").replace(/<t[^>]*>/g, "")));
  }
  const sheet = zip["xl/worksheets/sheet1.xml"];
  if (!sheet) return "";
  const rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheet.toString("utf8"))) && rows.length < 200) {
    const cells = [];
    const cellRe = /<c([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1];
      const v = /<v[^>]*>([\s\S]*?)<\/v>/.exec(cm[2]);
      const t = /<t[^>]*>([\s\S]*?)<\/t>/.exec(cm[2]);
      let value = v ? xmlText(v[1]) : t ? xmlText(t[1]) : "";
      if (/t="s"/.test(attrs) && v) value = shared[Number(value)] ?? "";
      cells.push(value);
    }
    rows.push(cells.join("\t"));
  }
  return rows.join("\n");
}

function pdfText(buf) {
  const chunks = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(buf)) && chunks.length < 400) {
    const end = buf.indexOf("endstream", m.index);
    if (end < 0) break;
    let data = buf.subarray(m.index + m[0].length, end);
    try { data = zlib.inflateSync(data); } catch { /* uncompressed or image */ }
    const s = data.toString("latin1");
    if (!/(Tj|TJ)/.test(s)) continue;
    const parts = [];
    const tjRe = /\(((?:\\.|[^\\()])*)\)\s*Tj|\[((?:[^\][]|\\.)*)\]\s*TJ/g;
    let t;
    while ((t = tjRe.exec(s))) {
      if (t[1] !== undefined) parts.push(pdfString(t[1]));
      else {
        const inner = /\(((?:\\.|[^\\()])*)\)/g;
        let im;
        let line = "";
        while ((im = inner.exec(t[2]))) line += pdfString(im[1]);
        parts.push(line);
      }
    }
    if (parts.length) chunks.push(parts.join(" "));
  }
  return chunks.join("\n").slice(0, 20000);
}
function pdfString(s) {
  return s.replace(/\\([nrtbf()\\])/g, (_, c) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[c] ?? c)).replace(/\\\d{1,3}/g, " ");
}

function extractPaths(paths) {
  return paths.slice(0, 5).map(file => {
    const resolved = fs.realpathSync(file);
    const name = path.basename(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const kind = kindForExt(ext);
    const size = fs.statSync(resolved).size;
    const base = { name, kind, size, content: "" };
    if (SECRET_RE.test(resolved)) throw new Error("Этот файл не подходит для контекста.");
    if (kind === "image") {
      if (size > 5 * 1024 * 1024) throw new Error("Изображение слишком большое (максимум 5 МБ).");
      const mime = ext === ".svg" ? "image/svg+xml" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : `image/${ext.slice(1)}`;
      return { ...base, dataUrl: `data:${mime};base64,${fs.readFileSync(resolved).toString("base64")}` };
    }
    if (size > 1024 * 1024) throw new Error("Файл слишком большой (максимум 1 МБ).");
    const buf = fs.readFileSync(resolved);
    if (kind === "pdf") return { ...base, content: pdfText(buf) };
    if (kind === "doc") return { ...base, content: docxText(buf).slice(0, 20000) };
    if (kind === "sheet") return { ...base, content: xlsxText(buf).slice(0, 20000) };
    if (buf.includes(0)) return base;
    return { ...base, content: buf.toString("utf8").slice(0, 20000) };
  });
}

handleApp("files:choose", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Прикрепить файлы",
    properties: ["openFile", "multiSelections"],
    filters: [{ name: "Все поддерживаемые", extensions: ["txt", "md", "csv", "log", "py", "js", "ts", "tsx", "jsx", "css", "html", "json", "rs", "cs", "sql", "toml", "yaml", "yml", "java", "cpp", "h", "c", "go", "rb", "php", "sh", "bat", "ps1", "xml", "pdf", "docx", "xlsx", "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg"] }],
  });
  if (result.canceled) return [];
  return extractPaths(result.filePaths);
});

handleApp("files:extract", (paths) => {
  if (!Array.isArray(paths)) return [];
  return extractPaths(paths.filter(p => typeof p === "string"));
});

const BLOCKED_CMD = [
  /\bformat\s+[a-z]:/i,
  /\bshutdown\b/i,
  /\bdiskpart\b/i,
  /\bcipher\s+\/w/i,
  /\breg\s+delete\s+HKLM/i,
  /\brm\s+-rf\s+\//i,
  /\brd\s+\/s\s+\/q\s+[a-z]:\\?(\s|$)/i,
  /Remove-Item[^|]*-Recurse[^|]*(Windows|Program Files)/i,
  /\bmkfs\b/i,
  /\bdel\s+\/[fsq]\s+[a-z]:\\?(\s|$)/i,
  /powershell[^|]*\s-(enc|encodedcommand)\b/i,
  /\bvssadmin\s+delete\s+shadows/i,
  /\bwbadmin\s+delete\s+catalog/i,
  /\bbcdedit\s+\/(set|deletevalue)/i,
  /\b(Stop|Restart)-Computer\b/i,
  /\breg\s+delete\s+HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run/i,
];
const PROTECTED_PATH = [/^[a-z]:\\?$/i, /^[a-z]:\\Windows(\\|$)/i, /^[a-z]:\\Program Files( \(x86\))?(\\|$)/i];

const IMAGE_MIME = {
  ".png": "image/png", ".apng": "image/apng", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".jfif": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".cur": "image/x-icon", ".bmp": "image/bmp", ".avif": "image/avif",
  ".tif": "image/tiff", ".tiff": "image/tiff",
};

function isProtected(p) {
  return PROTECTED_PATH.some((re) => re.test(p));
}

function resolveToolPath(cwd, rel) {
  if (typeof rel !== "string" || !rel.trim()) throw new Error("Не указан путь.");
  return path.resolve(cwd || os.homedir(), rel);
}

function execTool(name, args, cwd) {
  const a = args || {};
  if (name === "read_file") {
    const file = resolveToolPath(cwd, a.path);
    if (SECRET_RE.test(file)) throw new Error("Этот файл закрыт для чтения.");
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("Это не файл.");
    if (a.full === true && stat.size > 8 * 1024 * 1024) throw new Error("Файл больше 8 МБ — просмотр недоступен.");
    if (a.full !== true && stat.size > 64 * 1024) throw new Error("Файл больше 64 КБ.");
    const buf = fs.readFileSync(file);
    if (buf.includes(0)) throw new Error("Файл не текстовый.");
    return { ok: true, result: buf.toString("utf8") };
  }
  if (name === "read_image") {
    const file = resolveToolPath(cwd, a.path);
    if (SECRET_RE.test(file)) throw new Error("Этот файл закрыт для чтения.");
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("Это не файл.");
    if (stat.size > 25 * 1024 * 1024) throw new Error("Изображение больше 25 МБ.");
    const mime = IMAGE_MIME[path.extname(file).toLowerCase()];
    if (!mime) throw new Error("Неподдерживаемый формат изображения.");
    const buf = fs.readFileSync(file);
    return { ok: true, result: `data:${mime};base64,${buf.toString("base64")}`, size: stat.size, mime };
  }
  if (name === "write_file") {
    const file = resolveToolPath(cwd, a.path);
    if (isProtected(file) || SECRET_RE.test(file)) throw new Error("Запись в этот путь запрещена.");
    if (typeof a.content !== "string" || a.content.length > 200000) throw new Error("Некорректное содержимое файла.");
    let oldText = "";
    try { oldText = fs.readFileSync(file, "utf8"); } catch { /* new file */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, a.content, "utf8");
    return { ok: true, result: `Файл сохранён: ${file}`, diff: { path: file, oldText, newText: a.content } };
  }
  if (name === "edit_file") {
    const file = resolveToolPath(cwd, a.path);
    if (isProtected(file) || SECRET_RE.test(file)) throw new Error("Запись в этот путь запрещена.");
    if (typeof a.old_string !== "string" || !a.old_string || typeof a.new_string !== "string") throw new Error("Нужны old_string и new_string.");
    if (a.new_string.length > 200000) throw new Error("Слишком большой фрагмент.");
    const oldText = fs.readFileSync(file, "utf8");
    const idx = oldText.indexOf(a.old_string);
    if (idx < 0) throw new Error("Фрагмент old_string не найден в файле.");
    if (oldText.indexOf(a.old_string, idx + 1) >= 0) throw new Error("Фрагмент old_string встречается несколько раз. Укажите больше контекста.");
    const newText = oldText.slice(0, idx) + a.new_string + oldText.slice(idx + a.old_string.length);
    fs.writeFileSync(file, newText, "utf8");
    return { ok: true, result: `Файл изменён: ${file}`, diff: { path: file, oldText, newText } };
  }
  if (name === "list_tree") return projectIndex.tree(resolveToolPath(cwd, a.path || "."), a.depth);
  if (name === "report_file_roles") return projectIndex.reportRoles(cwd, a.files);
  if (name === "plugin_tools") return plugins.tools(a.id);
  if (name === "plugin_call") return plugins.call(a);
  if (name === "web_search") {
    if (typeof a.query !== "string" || !a.query.trim() || a.query.length > 200) throw new Error("Некорректный запрос.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    return electronNet.fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(a.query)}`, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
        "Upgrade-Insecure-Requests": "1",
        "Sec-Fetch-Dest": "document",
        "Sec-Fetch-Mode": "navigate",
        "Sec-Fetch-Site": "none",
      },
    }).then(async (res) => {
      if (!res.ok) throw new Error(`Поиск недоступен: HTTP ${res.status}`);
      const html = await res.text();
      if (/challenge-form|anomaly-modal/.test(html)) throw new Error("Поисковик запросил проверку. Повторите поиск позже.");
      const out = [];
      const clean = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
      const links = [...html.matchAll(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
      for (let i = 0; i < Math.min(links.length, 6); i++) {
        const link = links[i];
        let url = link[1].replace(/&amp;/g, "&");
        const uddg = /[?&]uddg=([^&]+)/.exec(url);
        if (uddg) url = decodeURIComponent(uddg[1]);
        const section = html.slice(link.index + link[0].length, links[i + 1]?.index ?? html.length);
        const snippet = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(section);
        out.push(`${i + 1}. ${clean(link[2])}\n   ${url}${snippet ? `\n   ${clean(snippet[1])}` : ""}`);
      }
      if (!out.length) throw new Error("Поиск не дал результатов.");
      return { ok: true, result: out.join("\n\n") };
    }).catch((err) => {
      if (controller.signal.aborted) throw new Error("Поиск не ответил за 25 секунд. Проверьте подключение к интернету.");
      throw new Error(err?.message || "Сбой поиска.");
    }).finally(() => clearTimeout(timer));
  }
  if (name === "list_dir") {
    const dir = resolveToolPath(cwd, a.path || ".");
    const entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 200);
    const lines = entries.map((e) => {
      if (e.isDirectory()) return `${e.name}/`;
      try { return `${e.name} (${fs.statSync(path.join(dir, e.name)).size} B)`; } catch { return e.name; }
    });
    return { ok: true, result: lines.join("\n") || "(пусто)" };
  }
  if (name === "delete_file") {
    const file = resolveToolPath(cwd, a.path);
    if (isProtected(file) || SECRET_RE.test(file)) throw new Error("Удаление в этом пути запрещено.");
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("Удалять можно только файлы.");
    fs.unlinkSync(file);
    return { ok: true, result: `Файл удалён: ${file}` };
  }
  if (name === "run_command") {
    if (typeof a.command !== "string" || !a.command.trim() || a.command.length > 2000) throw new Error("Некорректная команда.");
    if (BLOCKED_CMD.some((re) => re.test(a.command))) throw new Error("Команда заблокирована политикой безопасности.");
    const dir = a.cwd ? path.resolve(cwd || os.homedir(), a.cwd) : (cwd || os.homedir());
    if (!fs.existsSync(dir)) throw new Error("Рабочая папка не существует.");
    const timeout = Math.min(Math.max(Number(a.timeout) || 30000, 1000), 120000);
    return new Promise((resolve) => {
      exec(a.command, { cwd: dir, timeout, maxBuffer: 1024 * 1024, windowsHide: true, shell: "cmd.exe" }, (err, stdout, stderr) => {
        const out = `${stdout || ""}${stderr ? `\n${stderr}` : ""}`.slice(0, 8000);
        const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
        resolve({ ok: !err || code === 0, result: out || "(нет вывода)", code });
      });
    });
  }
  throw new Error(`Неизвестный инструмент: ${name}`);
}

handleApp("tool:exec", async (payload) => {
  const { name, args, cwd } = payload || {};
  activeTools++;
  try {
    const result = await execTool(name, args, typeof cwd === "string" ? cwd : null);
    if (result.ok && cwd && ["write_file", "edit_file", "delete_file", "run_command"].includes(name)) projectIndex.invalidate(cwd);
    return result;
  } catch (err) {
    return { ok: false, error: err?.message || "Ошибка инструмента." };
  } finally {
    activeTools--;
  }
});

handleApp("project:list-directory", ({ root, dir, refresh } = {}) => projectIndex.list(root, dir, refresh === true));
handleApp("project:get-roles", root => projectIndex.getRoles(root));
handleApp("plugins:list", () => plugins.list());
handleApp("plugins:connect", async input => {
  const result = await plugins.connect(input);
  if (!result.ok) throw new Error(result.error);
});
handleApp("plugins:disconnect", async id => {
  const result = await plugins.disconnect(id);
  if (!result.ok) throw new Error(result.error);
});
handleApp("skills:list", () => skills.list());
handleApp("skills:save", input => skills.save(input));
handleApp("skills:set-enabled", ({ id, enabled } = {}) => skills.setEnabled(id, enabled));
handleApp("skills:remove", id => skills.remove(id));
handleApp("updates:get", () => updater.getState());
handleApp("updates:check", () => updater.check());
handleApp("updates:install", () => updater.downloadAndInstall());
handleApp("updates:acknowledge", () => updater.acknowledgeNotes());
onApp("agent:busy", (_event, busy) => {
  agentBusy = busy === true;
});

handleApp("shell:openExternal", (url) => {
  if (typeof url !== "string" || !/^https:\/\//i.test(url)) return false;
  shell.openExternal(url);
  return true;
});
handleApp("shell:open-path", async (file) => {
  if (typeof file !== "string" || SECRET_RE.test(file) || isProtected(file)) return false;
  try { if (!fs.statSync(file).isFile()) return false; } catch { return false; }
  return (await shell.openPath(file)) === "";
});
handleApp("shell:show-in-folder", (file) => {
  if (typeof file !== "string") return false;
  try { fs.statSync(file); } catch { return false; }
  shell.showItemInFolder(file);
  return true;
});
handleApp("archive:list", (file) => {
  if (typeof file !== "string" || SECRET_RE.test(file)) throw new Error("Некорректный путь.");
  return archives.listArchive(file);
});
handleApp("archive:read", ({ file, entry } = {}) => {
  if (typeof file !== "string" || SECRET_RE.test(file)) throw new Error("Некорректный путь.");
  return archives.readArchiveEntry(file, entry);
});
handleApp("archive:extract", ({ file, entry, dest } = {}) => {
  if (typeof file !== "string" || typeof dest !== "string" || isProtected(dest) || SECRET_RE.test(dest)) throw new Error("Запись в этот путь запрещена.");
  return archives.extractArchiveEntry(file, entry, dest);
});
handleApp("archive:extract-all", ({ file, dest } = {}) => {
  if (typeof file !== "string" || typeof dest !== "string" || isProtected(dest) || SECRET_RE.test(dest)) throw new Error("Запись в этот путь запрещена.");
  return archives.extractArchiveAll(file, dest);
});
handleApp("terminal:exec", ({ command, cwd } = {}) => execTool("run_command", { command, cwd, timeout: 30000 }, typeof cwd === "string" ? cwd : null));

handleApp("server:tokenize", async (content) => {
  if (typeof content !== "string" || !serverReady) return null;
  try {
    const res = await fetch(`${API}/tokenize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return Array.isArray(json.tokens) ? json.tokens.length : null;
  } catch {
    return null;
  }
});

handleApp("setup:defaults", () => {
  try {
    const file = path.join(path.dirname(app.getPath("exe")), "install-id.ini");
    const text = fs.readFileSync(file, "utf8");
    const values = Object.fromEntries(text.split(/\r?\n/).filter(line => line.includes("=")).map(line => {
      const i = line.indexOf("=");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }));
    return values.installId ? { installId: values.installId } : null;
  } catch {
    return null;
  }
});

handleApp("threads:load", () => readThreads());

function readThreads() {
  try {
    return JSON.parse(fs.readFileSync(threadsFile(), "utf8"));
  } catch {
    return [];
  }
}

handleApp("threads:export", async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Экспорт чатов",
    defaultPath: path.join(app.getPath("documents"), "byte-ai-chats.json"),
    filters: [{ name: "JSON", extensions: ["json"] }],
  });
  if (result.canceled || !result.filePath) return false;
  try {
    fs.writeFileSync(result.filePath, JSON.stringify(readThreads(), null, 2), "utf8");
    return true;
  } catch {
    return false;
  }
});

handleApp("threads:save", (threads) => {
  try {
    if (!Array.isArray(threads) || threads.length > 2000) return false;
    saveJson(threadsFile(), threads);
    return true;
  } catch (err) {
    console.error("threads save error:", err.message);
    return false;
  }
});

onApp("chat:stop", (_event, id) => {
  const controller = streams.get(id);
  if (controller) {
    controller.abort();
    streams.delete(id);
  }
});

onApp("chat:start", async (event, payload) => {
  const { id, messages, temperature } = payload || {};
  const maxTokens = [512, 1024, 2048, 4096].includes(payload?.maxTokens) ? payload.maxTokens : 2048;
  const send = (channel, data) => {
    if (!event.sender.isDestroyed()) event.sender.send(channel, data);
  };
  if (!AI_AVAILABLE || !serverReady) {
    send("chat:error", { id, message: "AI_NOT_AVAILABLE" });
    return;
  }
  const controller = new AbortController();
  streams.set(id, controller);
  try {
    const res = await fetch(`${API}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: "byte-ai",
        messages,
        temperature: typeof temperature === "number" ? temperature : 0.7,
        max_tokens: maxTokens,
        stream: true,
        stream_options: { include_usage: true },
      }),
    });
    if (!res.ok || !res.body) {
      send("chat:error", { id, message: `Ошибка сервера: HTTP ${res.status}` });
      streams.delete(id);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, "");
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const json = JSON.parse(data);
          if (json.usage) send("chat:usage", { id, usage: json.usage });
          const token = json.choices?.[0]?.delta?.content;
          if (token) send("chat:token", { id, token });
        } catch {
          /* ignore keep-alive / partial */
        }
      }
    }
    send("chat:done", { id });
  } catch (err) {
    if (controller.signal.aborted) {
      send("chat:done", { id });
    } else {
      send("chat:error", { id, message: err?.message || "Сбой соединения с Byte AI." });
    }
  } finally {
    streams.delete(id);
  }
});

handleApp("user:name", () => {
  try {
    return os.userInfo().username;
  } catch {
    return "";
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    showWindow();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId("ai.byte.desktop");
    if (!process.env.VITE_DEV_SERVER_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            "Content-Security-Policy": [
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:8080; object-src 'none'; base-uri 'self'; form-action 'self'; frame-src https:",
            ],
          },
        });
      });
    }
    app.on("will-attach-webview", (event, webPreferences, params) => {
      delete webPreferences.preload;
      webPreferences.nodeIntegration = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      if (params.partition !== "persist:bytebrowser") event.preventDefault();
    });
    app.on("web-contents-created", (_event, contents) => {
      if (contents.getType() !== "webview") return;
      contents.setWindowOpenHandler(({ url }) => {
        if (/^https:\/\//i.test(url)) void shell.openExternal(url);
        return { action: "deny" };
      });
      contents.on("will-navigate", (event, url) => {
        if (!/^https?:\/\//i.test(url) && url !== "about:blank") event.preventDefault();
      });
    });
    projectIndex = createProjectIndex({ app, getWindow: () => mainWindow });
    plugins = createPluginManager({ app, shell, getWindow: () => mainWindow });
    updater = createUpdater({ app, net: electronNet, getWindow: () => mainWindow, beforeInstall: () => !agentBusy && activeTools === 0 && streams.size === 0 });
    skills = createSkillStore({ app, getWindow: () => mainWindow });
    if (BAKED_UPDATE_FEED && !updater.getState().feedUrl) updater.setFeed(BAKED_UPDATE_FEED);
    createWindow();
    void plugins.list().catch(err => console.error("Plugin startup:", err.message));
    updater.start();
    ensureServer();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    forceQuit = true;
    updater?.dispose();
    void plugins?.dispose().catch(err => console.error("Plugin shutdown:", err.message));
    for (const controller of streams.values()) controller.abort();
    streams.clear();
  });
}