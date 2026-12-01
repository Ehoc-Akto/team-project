import { createElement, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  execTool, extractArchiveAll, extractArchiveEntry, getProjectRoles, listProjectDirectory,
  openExternal, openPathDefault, readArchiveEntry, showInFolder, terminalExec, watchProjectRoles,
  type ArchiveInfo, type FileRole, type ProjectDirectory, type ToolDiff,
} from "./lib/chat";
import { highlightCode, langForPath } from "./lib/highlight";
import { baseOf, dirOf, importCandidates, joinPath, parseImports } from "./lib/imports";
import { useT } from "./lib/i18n";
import { Icon, type IconName } from "./ui";
import DiffView from "./DiffView";

export type PanelTab = "code" | "files" | "browser" | "terminal" | "review";
export type Viewer = {
  path: string; name: string; content: string; loading: boolean; error?: string;
  image?: { dataUrl: string; size: number; mime: string };
  archive?: ArchiveInfo;
};
type DirectoryState = { data?: ProjectDirectory; loading?: boolean; error?: string };
type TreeSnapshot = { directories: Record<string, DirectoryState>; expanded: Set<string>; roles: Record<string, FileRole> };
const treeCache = new Map<string, TreeSnapshot>();
const normalize = (path: string) => path.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
export const IMAGE_RE = /\.(png|apng|jpe?g|jfif|gif|webp|svg|ico|cur|bmp|avif|tiff?)$/i;
export const ARCHIVE_RE = /\.(zip|jar|war|ear|apk|ipa|tar|tgz|gz|bz2?|xz|7z|rar)$/i;
function iconForFile(path: string): IconName {
  if (IMAGE_RE.test(path)) return "image";
  if (ARCHIVE_RE.test(path)) return "archive";
  if (/\.(csv|xlsx?|sql)$/i.test(path)) return "table";
  if (/\.(json|ya?ml|toml|ini|config)$/i.test(path)) return "settings";
  if (/\.(tsx?|jsx?|py|cs|cpp|c|h|go|rs|java|css|html)$/i.test(path)) return "code";
  return "file";
}
const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : n > 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`);

function ImageViewer({ image, name }: { image: NonNullable<Viewer["image"]>; name: string }) {
  const t = useT();
  const stageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const fitScale = dims && stage.w > 0 ? Math.min(stage.w / dims.w, stage.h / dims.h, 1) : 1;
  const scale = zoom === "fit" ? fitScale : zoom;
  const clamp = (z: number) => Math.min(32, Math.max(0.05, z));

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const cx = e.clientX - r.left - r.width / 2;
        const cy = e.clientY - r.top - r.height / 2;
        const next = clamp(scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15));
        setPan(p => ({ x: cx - (cx - p.x) * (next / scale), y: cy - (cy - p.y) * (next / scale) }));
        setZoom(next);
      } else {
        setPan(p => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scale]);

  const reset = (z: number | "fit") => { setZoom(z); setPan({ x: 0, y: 0 }); };
  return <div className="fp-image">
    <div className="fp-image-bar">
      <button type="button" aria-label={t("panel.zoomOut")} title={t("panel.zoomOut")} onClick={() => setZoom(clamp(scale / 1.25))}>−</button>
      <span className="fp-image-zoom">{Math.round(scale * 100)}%</span>
      <button type="button" aria-label={t("panel.zoomIn")} title={t("panel.zoomIn")} onClick={() => setZoom(clamp(scale * 1.25))}>+</button>
      <button type="button" className={zoom === "fit" ? "active" : ""} onClick={() => reset("fit")}>{t("panel.fit")}</button>
      <button type="button" className={zoom === 1 ? "active" : ""} onClick={() => reset(1)}>1:1</button>
      <span className="fp-image-meta">{dims ? `${dims.w}×${dims.h} · ` : ""}{t("panel.kb", { n: (image.size / 1024).toFixed(1) })}</span>
    </div>
    <div
      className={`fp-image-stage ${dragging ? "dragging" : ""}`}
      ref={stageRef}
      title={t("panel.imageHint")}
      onPointerDown={e => { drag.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y }; setDragging(true); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic events */ } }}
      onPointerMove={e => { if (drag.current) setPan({ x: drag.current.px + e.clientX - drag.current.sx, y: drag.current.py + e.clientY - drag.current.sy }); }}
      onPointerUp={() => { drag.current = null; setDragging(false); }}
      onPointerCancel={() => { drag.current = null; setDragging(false); }}
      onDoubleClick={() => reset(zoom === "fit" ? 1 : "fit")}
    >
      {failed ? <div className="fp-note error">{t("panel.imageError")}</div> : <div
        className="fp-image-canvas"
        style={{ width: dims ? dims.w * scale : 0, height: dims ? dims.h * scale : 0, transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px))` }}
      >
        <img
          src={image.dataUrl}
          alt={name}
          draggable={false}
          onLoad={e => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={() => setFailed(true)}
        />
      </div>}
    </div>
  </div>;
}

const ROW_H = 18;
function VirtualLines({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 120 });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const start = Math.max(0, Math.floor(el.scrollTop / ROW_H) - 10);
    const end = Math.min(lines.length, start + Math.ceil(el.clientHeight / ROW_H) + 20);
    setRange({ start, end });
  };
  useEffect(() => {
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [lines.length]);
  return <div className="fp-lines fp-virtual" ref={ref} onScroll={update}>
    <div style={{ height: range.start * ROW_H }} />
    {lines.slice(range.start, range.end).map((line, i) => (
      <div className="fp-line" key={range.start + i} style={{ height: ROW_H }}>
        <span className="fp-num">{range.start + i + 1}</span>
        <span className="fp-text nowrap">{line.length ? line : " "}</span>
      </div>
    ))}
    <div style={{ height: Math.max(0, (lines.length - range.end) * ROW_H) }} />
  </div>;
}

function CodeLines({ content, path }: { content: string; path: string }) {
  const lines = useMemo(() => highlightCode(content, langForPath(path)), [content, path]);
  return <div className="fp-lines">{lines.map((line, i) => <div className="fp-line" key={i}><span className="fp-num">{i + 1}</span><span className="fp-text">{line.length ? line : " "}</span></div>)}</div>;
}

type WebviewEl = HTMLElement & { goBack(): void; goForward(): void; reload(): void };
function BrowserView() {
  const t = useT();
  const [url, setUrl] = useState("https://duckduckgo.com");
  const [draft, setDraft] = useState("https://duckduckgo.com");
  const [fail, setFail] = useState(false);
  const ref = useRef<WebviewEl | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onNav = (e: Event) => {
      const next = (e as Event & { url?: string }).url;
      if (next) { setUrl(next); setDraft(next); }
      setFail(false);
    };
    const onFail = (e: Event) => {
      const code = (e as Event & { errorCode?: number }).errorCode;
      if (code !== -3) setFail(true);
    };
    el.addEventListener("did-navigate", onNav);
    el.addEventListener("did-fail-load", onFail);
    return () => { el.removeEventListener("did-navigate", onNav); el.removeEventListener("did-fail-load", onFail); };
  }, []);
  const go = (raw: string) => {
    let v = raw.trim();
    if (!v) return;
    if (!/^https?:\/\//i.test(v)) v = /^[^\s]+\.[^\s]{2,}$/.test(v) ? `https://${v}` : `https://duckduckgo.com/?q=${encodeURIComponent(v)}`;
    setFail(false);
    setUrl(v);
    setDraft(v);
  };
  return <div className="fp-browser">
    <div className="fp-browser-bar">
      <button type="button" className="ta" aria-label={t("panel.back")} title={t("panel.back")} onClick={() => ref.current?.goBack()}><Icon name="back" size={14} /></button>
      <button type="button" className="ta" aria-label={t("panel.forward")} title={t("panel.forward")} onClick={() => ref.current?.goForward()}><Icon name="arrow" size={14} /></button>
      <button type="button" className="ta" aria-label={t("panel.reload")} title={t("panel.reload")} onClick={() => ref.current?.reload()}><Icon name="refresh" size={14} /></button>
      <form onSubmit={e => { e.preventDefault(); go(draft); }}>
        <input value={draft} onChange={e => setDraft(e.target.value)} placeholder={t("panel.browserUrl")} aria-label={t("panel.browserUrl")} spellCheck={false} />
      </form>
      <button type="button" className="ta" aria-label={t("panel.openExternal")} title={t("panel.openExternal")} onClick={() => void openExternal(url)}><Icon name="link" size={14} /></button>
    </div>
    {fail && <div className="fp-browser-fail"><Icon name="info" size={14} /><span>{t("panel.browserFail")}</span></div>}
    {createElement("webview", { ref, src: url, partition: "persist:bytebrowser", className: "fp-webview" })}
  </div>;
}

function TerminalView({ cwd }: { cwd: string }) {
  const t = useT();
  const [blocks, setBlocks] = useState<{ cmd: string; out: string; code?: number }[]>([]);
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [blocks, busy]);
  const run = async (e: React.FormEvent) => {
    e.preventDefault();
    const c = cmd.trim();
    if (!c || busy) return;
    setCmd("");
    setBusy(true);
    setBlocks(prev => [...prev, { cmd: c, out: "" }]);
    const res = await terminalExec(c, cwd || undefined);
    setBlocks(prev => {
      const next = [...prev];
      next[next.length - 1] = { cmd: c, out: res.result ?? res.error ?? "", code: res.code };
      return next;
    });
    setBusy(false);
  };
  return <div className="fp-terminal">
    <div className="fp-term-bar">
      <span className="fp-term-cwd" title={cwd || "~"}>{cwd || "~"}</span>
      <button type="button" className="ta" aria-label={t("panel.terminalClear")} title={t("panel.terminalClear")} onClick={() => setBlocks([])}><Icon name="trash" size={14} /></button>
    </div>
    <div className="fp-term-out">
      {blocks.map((b, i) => (
        <div className="fp-term-block" key={i}>
          <div className="fp-term-cmd"><span>❯</span>{b.cmd}</div>
          {b.out && <pre className={b.code ? "err" : ""}>{b.out}</pre>}
        </div>
      ))}
      {busy && <div className="fp-term-cmd running"><span>❯</span>{t("panel.terminalRunning")}</div>}
      <div ref={endRef} />
    </div>
    <form className="fp-term-input" onSubmit={e => void run(e)}>
      <span>❯</span>
      <input value={cmd} onChange={e => setCmd(e.target.value)} placeholder={t("panel.terminalPlaceholder")} aria-label={t("panel.terminalPlaceholder")} disabled={busy} spellCheck={false} />
    </form>
  </div>;
}

function ReviewView({ diffs, onOpen }: { diffs: ToolDiff[]; onOpen: (p: string) => void }) {
  const t = useT();
  if (!diffs.length) return <div className="fp-note"><p>{t("panel.reviewEmpty")}</p></div>;
  return <div className="fp-body fp-review">
    {diffs.map(d => (
      <div className="fp-review-item" key={d.path}>
        <button type="button" className="fp-review-head" onClick={() => onOpen(d.path)} title={d.path}>
          <Icon name="file" size={14} />
          <span>{baseOf(d.path)}</span>
          <em>{t("panel.reviewChanged")}</em>
        </button>
        <DiffView diff={d} onOpen={onOpen} />
      </div>
    ))}
  </div>;
}

type EntryState = { p: string; loading?: boolean; error?: string; content?: string; image?: { dataUrl: string; size: number; mime: string } };

export default function FilePanel({ viewer, projectPath, tab, extras, reviewDiffs, onCollapse, onOpen, onTab, onNewTask, onMenu, onChooseProject, onResizeStart }: {
  viewer: Viewer | null;
  projectPath: string | null;
  tab: PanelTab;
  extras: PanelTab[];
  reviewDiffs: ToolDiff[];
  onCollapse: () => void;
  onOpen: (path: string) => void;
  onTab: (tab: PanelTab) => void;
  onNewTask: () => void;
  onMenu: (e: MouseEvent) => void;
  onChooseProject: () => void;
  onResizeStart?: (e: MouseEvent) => void;
}) {
  const t = useT();
  const [directories, setDirectories] = useState<Record<string, DirectoryState>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [roles, setRoles] = useState<Record<string, FileRole>>({});
  const [revision, setRevision] = useState(0);
  const [entry, setEntry] = useState<EntryState | null>(null);
  const [extracted, setExtracted] = useState<Set<string>>(new Set());
  const [archiveNote, setArchiveNote] = useState("");
  const [busyAll, setBusyAll] = useState(false);
  const root = projectPath || (viewer ? dirOf(viewer.path) : "");
  const generation = useRef(0);
  const pending = useRef(new Set<string>());
  const stateRef = useRef<TreeSnapshot & { root: string }>({ root, directories, expanded, roles });
  stateRef.current = { root, directories, expanded, roles };
  const lang = langForPath(viewer?.path ?? "");
  const content = viewer?.content ?? "";
  const isLarge = content.length > 256 * 1024;
  const lines = useMemo(() => (isLarge || viewer?.archive ? [] : highlightCode(content, lang)), [content, lang, isLarge, viewer?.archive]);
  const rawLines = useMemo(() => (isLarge ? content.split("\n") : []), [content, isLarge]);
  const imports = useMemo(() => (isLarge || viewer?.archive ? [] : parseImports(content, lang)), [content, lang, isLarge, viewer?.archive]);
  const lineCount = isLarge ? rawLines.length : lines.length;

  useEffect(() => { setEntry(null); setExtracted(new Set()); setArchiveNote(""); }, [viewer?.path]);
  useEffect(() => {
    const current = ++generation.current;
    let active = true;
    pending.current.clear();
    const cached = revision === 0 && root ? treeCache.get(normalize(root)) : undefined;
    if (cached) {
      setDirectories(cached.directories);
      setExpanded(new Set(cached.expanded));
      setRoles(cached.roles);
    } else {
      setDirectories({});
      setExpanded(new Set());
      setRoles({});
      if (root) {
        setDirectories({ "": { loading: true } });
        void listProjectDirectory(root, "", revision > 0).then(data => {
          if (active && current === generation.current) setDirectories(prev => ({ ...prev, "": { data } }));
        }).catch(error => {
          if (active && current === generation.current) setDirectories(prev => ({ ...prev, "": { error: String(error.message ?? error) } }));
        });
      }
    }
    if (!root) return;
    void getProjectRoles(root).then(data => { if (active) setRoles(data); }).catch(() => {});
    const off = watchProjectRoles(data => { if (normalize(data.root) === normalize(root)) setRoles(data.roles); });
    return () => {
      active = false;
      off();
      const s = stateRef.current;
      if (s.root && s.directories[""]?.data) {
        if (treeCache.size > 12) treeCache.delete(treeCache.keys().next().value as string);
        treeCache.set(normalize(s.root), { directories: s.directories, expanded: s.expanded, roles: s.roles });
      }
    };
  }, [root, revision]);

  async function loadDirectory(dir: string) {
    if (pending.current.has(dir)) return;
    pending.current.add(dir);
    const current = generation.current;
    setDirectories(prev => ({ ...prev, [dir]: { loading: true } }));
    try {
      const data = await listProjectDirectory(root, dir);
      if (current === generation.current) setDirectories(prev => ({ ...prev, [dir]: { data } }));
    } catch (error) {
      if (current === generation.current) setDirectories(prev => ({ ...prev, [dir]: { error: String((error as Error).message) } }));
    } finally {
      if (current === generation.current) pending.current.delete(dir);
    }
  }

  async function openImport(spec: string) {
    if (!viewer) return;
    const dir = dirOf(viewer.path);
    for (const candidate of importCandidates(dir, spec)) {
      const res = await execTool({ name: "read_file", args: { path: candidate } }, null);
      if (res.ok) { onOpen(candidate); return; }
    }
    onOpen(joinPath(dir, spec));
  }

  const extractDest = () => joinPath(dirOf(viewer?.path ?? ""), baseOf(viewer?.path ?? "").replace(/\.[^.]+$/, "") + "_extracted");

  async function openEntry(p: string) {
    if (!viewer) return;
    setEntry({ p, loading: true });
    try {
      const data = await readArchiveEntry(viewer.path, p);
      setEntry({ p, content: data.content, image: data.dataUrl ? { dataUrl: data.dataUrl, size: data.size ?? 0, mime: data.mime ?? "" } : undefined });
    } catch (err) {
      setEntry({ p, error: err instanceof Error ? err.message : String(err) });
    }
  }

  async function extractEntry(p: string) {
    if (!viewer) return;
    try {
      await extractArchiveEntry(viewer.path, p, extractDest());
      setExtracted(prev => new Set(prev).add(p));
      setArchiveNote(t("panel.extracted", { name: p }));
    } catch (err) {
      setArchiveNote(err instanceof Error ? err.message : String(err));
    }
  }

  async function extractAll() {
    if (!viewer || busyAll) return;
    setBusyAll(true);
    try {
      const res = await extractArchiveAll(viewer.path, extractDest());
      setArchiveNote(t("panel.extractedAll", { n: res.count }));
    } catch (err) {
      setArchiveNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAll(false);
    }
  }

  function renderDirectory(dir: string, depth: number): ReactNode {
    const state = directories[dir];
    if (state?.loading) return <div className="fp-note" role="status">{t("panel.treeLoading")}</div>;
    if (state?.error) return <div className="fp-note error">{state.error}<button className="set-btn" onClick={() => void loadDirectory(dir)}>{t("panel.refresh")}</button></div>;
    if (!state?.data) return null;
    return <>
      {state.data.entries.map(entry => {
        const open = expanded.has(entry.p);
        const role = roles[entry.p];
        const color = entry.d ? "directory" : role?.importance ?? "unknown";
        return <div key={entry.p}>
          <button type="button" className={`fp-tree-row ${entry.d ? "dir" : "file"} ${viewer && normalize(viewer.path) === normalize(joinPath(root, entry.p)) ? "active" : ""}`}
            style={{ paddingLeft: 10 + depth * 14 }}
            title={`${entry.p}${!entry.d ? ` — ${t(`panel.role.${color}`)}${role ? `: ${role.reason}` : ""}` : ""}`}
            aria-expanded={entry.d ? open : undefined}
            onClick={() => {
              if (!entry.d) { onOpen(joinPath(root, entry.p)); onTab("code"); return; }
              setExpanded(prev => { const next = new Set(prev); open ? next.delete(entry.p) : next.add(entry.p); return next; });
              if (!open && !directories[entry.p]?.data) void loadDirectory(entry.p);
            }}>
            <span className={`fp-tree-chevron ${entry.d ? open ? "open" : "" : "spacer"}`}><Icon name="chevron" size={12} /></span>
            <span className={`fp-file-icon role-${color}`}><Icon name={entry.d ? "folder" : iconForFile(entry.p)} size={15} /></span>
            <span className="fp-tree-name">{baseOf(entry.p)}</span>
          </button>
          {entry.d && open && renderDirectory(entry.p, depth + 1)}
        </div>;
      })}
      {state.data.truncated && <div className="fp-note">{t("panel.truncated")}</div>}
      {!state.data.entries.length && <div className="fp-note">{t("panel.treeEmpty")}</div>}
    </>;
  }

  const tabs: { id: PanelTab; icon: IconName; label: string; disabled?: boolean }[] = [
    { id: "code", icon: "code", label: t("panel.view"), disabled: !viewer },
    { id: "files", icon: "folder", label: t("panel.files") },
    ...extras.map(id => ({
      id,
      icon: (id === "browser" ? "globe" : id === "terminal" ? "terminal" : "commit") as IconName,
      label: t(id === "browser" ? "panel.browser" : id === "terminal" ? "panel.terminal" : "panel.review"),
    })),
  ];

  let body: ReactNode;
  if (tab === "browser") body = <BrowserView />;
  else if (tab === "terminal") body = <TerminalView cwd={root} />;
  else if (tab === "review") body = <ReviewView diffs={reviewDiffs} onOpen={onOpen} />;
  else if (tab === "code" && viewer) {
    body = <div className="fp-body">
      {viewer.loading ? <div className="fp-note">{t("panel.loading")}</div>
        : viewer.error ? <div className="fp-cantopen">
          <span className="fp-cantopen-icon"><Icon name="file" size={26} /></span>
          <strong>{t("panel.cantOpen")}</strong>
          <p>{t("panel.cantOpenSub")}</p>
          <small>{viewer.error}</small>
          <div className="fp-cantopen-actions">
            <button type="button" className="set-btn accent" onClick={() => void openPathDefault(viewer.path)}>{t("panel.openDefault")}</button>
            <button type="button" className="set-btn" onClick={() => void showInFolder(viewer.path)}>{t("panel.showInFolder")}</button>
          </div>
        </div>
          : viewer.image ? <ImageViewer image={viewer.image} name={viewer.name} />
            : viewer.archive ? <div className="fp-archive">
              {entry ? <div className="fp-archive-entry">
                <div className="fp-archive-bar">
                  <button type="button" className="ta" aria-label={t("panel.entryBack")} title={t("panel.entryBack")} onClick={() => setEntry(null)}><Icon name="back" size={14} /></button>
                  <span className="fp-archive-path" title={entry.p}>{entry.p}</span>
                  <button type="button" className="set-btn" onClick={() => void extractEntry(entry.p)}>{t("panel.extract")}</button>
                </div>
                {entry.loading ? <div className="fp-note">{t("panel.loading")}</div>
                  : entry.error ? <div className="fp-note error">{entry.error}</div>
                    : entry.image ? <ImageViewer image={entry.image} name={entry.p} />
                      : <CodeLines content={entry.content ?? ""} path={entry.p} />}
              </div> : <>
                <div className="fp-archive-bar">
                  <span className="fp-archive-kind">{viewer.archive.kind.toUpperCase()} · {t("panel.archiveEntries", { n: viewer.archive.entries.length })}</span>
                  <button type="button" className="set-btn" disabled={busyAll} onClick={() => void extractAll()}>{t("panel.extractAll")}</button>
                </div>
                <div className="fp-archive-list">
                  {viewer.archive.entries.map(e => (
                    <div className="fp-archive-row" key={e.p}>
                      <button type="button" className="fp-archive-open" disabled={e.dir} title={e.p} onClick={() => void openEntry(e.p)}>
                        <span className={`fp-file-icon role-unknown`}><Icon name={e.dir ? "folder" : iconForFile(e.p)} size={15} /></span>
                        <span className="fp-archive-name">{e.p}</span>
                        {!e.dir && <em>{fmtSize(e.size)}</em>}
                      </button>
                      {!e.dir && <button type="button" className="ta" aria-label={t("panel.extract")} title={t("panel.extract")} onClick={() => void extractEntry(e.p)}>
                        <Icon name={extracted.has(e.p) ? "check" : "download"} size={14} />
                      </button>}
                    </div>
                  ))}
                  {!viewer.archive.entries.length && <div className="fp-note">{t("panel.treeEmpty")}</div>}
                </div>
                {archiveNote && <div className="fp-note">{archiveNote}</div>}
              </>}
            </div> : <>
              {imports.length > 0 && <div className="fp-imports">
                <span className="fp-imports-label">{t("panel.imports")}</span>
                <div className="fp-imports-chips">{imports.map(imp => imp.local ?
                  <button type="button" key={imp.spec} className="fp-chip local" title={imp.spec} onClick={() => void openImport(imp.spec)}><Icon name="file" size={12} />{imp.spec}</button> :
                  <span key={imp.spec} className="fp-chip" title={imp.spec}><Icon name="plugins" size={12} />{imp.spec}</span>)}</div>
              </div>}
              {isLarge ? <VirtualLines lines={rawLines} /> : <div className="fp-lines">{lines.map((line, i) => <div className="fp-line" key={i}><span className="fp-num">{i + 1}</span><span className="fp-text">{line.length ? line : " "}</span></div>)}</div>}
              <div className="fp-foot">{t("panel.lines", { n: lineCount })} · {viewer.path.split(".").pop()}</div>
            </>}
    </div>;
  } else if (tab === "files" || !viewer) {
    body = <>
      <div className="fp-tree-root" title={root}><Icon name="folder" size={14} /><span>{root ? baseOf(root) : t("panel.chooseProject")}</span>
        <button type="button" className="ta" disabled={!root} title={t("panel.refresh")} aria-label={t("panel.refresh")} onClick={() => { treeCache.delete(normalize(root)); setRevision(v => v + 1); }}><Icon name="refresh" size={14} /></button>
      </div>
      {root ? <div className="fp-body"><div className="fp-tree">{renderDirectory("", 0)}</div></div>
        : <div className="fp-note"><p>{t("panel.chooseProject")}</p><button type="button" className="set-btn" onClick={onChooseProject}>{t("panel.chooseProject")}</button></div>}
    </>;
  } else {
    body = <div className="fp-note"><p>{t("panel.chooseProject")}</p></div>;
  }

  return <aside className="file-panel">
    {onResizeStart && <div className="resize-handle panel-resize" role="separator" aria-orientation="vertical" onMouseDown={onResizeStart} />}
    <div className="fp-head">
      <button type="button" className="fp-collapse" aria-label={t("panel.collapse")} title={t("panel.collapse")} onClick={onCollapse}><Icon name="panel" size={16} /></button>
      <Icon name={viewer && tab === "code" ? "file" : "folder"} size={15} />
      <span className="fp-name" title={tab === "code" ? viewer?.path : root}>{tab === "code" && viewer ? viewer.name : root ? baseOf(root) : t("panel.files")}</span>
      <span className="fp-head-actions">
        <button type="button" className="ta" aria-label={t("panel.sideTask")} title={t("panel.sideTask")} onClick={onNewTask}><Icon name="plus" size={15} /></button>
        <button type="button" className="ta" aria-label={t("panel.menu")} title={t("panel.menu")} onClick={onMenu}><Icon name="dots" size={15} /></button>
      </span>
    </div>
    <div className="fp-tabs">
      {tabs.map(x => (
        <button type="button" key={x.id} disabled={x.disabled} className={tab === x.id ? "active" : ""} onClick={() => onTab(x.id)}>
          <Icon name={x.icon} size={13} />{x.label}
        </button>
      ))}
    </div>
    {body}
  </aside>;
}