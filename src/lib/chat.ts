import { translate } from "./i18n";
import { loadSettings } from "./settings";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

const errText = (key: string, vars?: Record<string, string | number>) => translate(loadSettings().lang, key, vars);

export const SYSTEM_PROMPT =
  "You are Byte AI, a helpful local coding assistant. Answer clearly and concisely. " +
  "When you write code, use fenced markdown code blocks with the language tag. " +
  "Prefer correct, runnable examples and brief explanations.";

export type Project = { name: string; path: string; color?: string };
export type FileKind = "image" | "pdf" | "doc" | "sheet" | "code" | "text" | "other";
export type ContextFile = { name: string; content: string; kind: FileKind; size?: number; dataUrl?: string };
export type ToolCall = { name: string; args: Record<string, unknown> };
export type ToolDiff = { path: string; oldText: string; newText: string };
export type FileRole = { importance: "red" | "orange" | "yellow" | "green" | "black"; reason: string; updatedAt: number };
export type ProjectDirectory = { entries: { p: string; d: boolean }[]; truncated: boolean };
export type ToolResult = { ok: boolean; result?: string; error?: string; code?: number; diff?: ToolDiff; tree?: { p: string; d: boolean }[]; roles?: Record<string, FileRole>; size?: number; mime?: string };
export async function listProjectDirectory(root: string, dir = "", refresh = false): Promise<ProjectDirectory> {
  const api = desktop();
  if (!api) throw new Error(errText("err.agentDesktop"));
  return api.listProjectDirectory(root, dir, refresh);
}
export async function getProjectRoles(root: string): Promise<Record<string, FileRole>> {
  return desktop()?.getProjectRoles(root) ?? {};
}
export function watchProjectRoles(cb: (data: { root: string; roles: Record<string, FileRole> }) => void): () => void {
  return desktop()?.onProjectRoles(cb) ?? (() => {});
}
export type PluginConnection = { id: string; name: string; url: string; auth: "oauth" | "token" | "none"; status: "connected" | "connecting" | "disconnected" | "error"; error: string; toolCount: number };
export type PluginInput = Pick<PluginConnection, "id" | "name" | "url" | "auth"> & { token?: string };
export type UpdateState = { version: string; feedUrl: string; status: "idle" | "checking" | "available" | "downloading" | "installing" | "error"; available: null | { version: string; notes: string; publishedAt: string }; progress: number; error: string; releaseNotes: null | { version: string; notes: string } };
export const isDesktop = () => !!desktop();
export async function listPlugins(): Promise<PluginConnection[]> { return desktop()?.listPlugins() ?? []; }
export async function connectPlugin(input: PluginInput): Promise<void> {
  const api = desktop();
  if (!api) throw new Error(errText("plugins.desktop"));
  await api.connectPlugin(input);
}
export async function disconnectPlugin(id: string): Promise<void> { await desktop()?.disconnectPlugin(id); }
export function watchPlugins(cb: (rows: PluginConnection[]) => void): () => void { return desktop()?.onPlugins(cb) ?? (() => {}); }
export type Skill = { id: string; name: string; body: string; enabled: boolean; custom: boolean };
export type SkillInput = { id?: string; name: string; body: string; custom?: boolean };
export async function listSkills(): Promise<Skill[]> { return desktop()?.listSkills() ?? []; }
export async function saveSkill(input: SkillInput): Promise<Skill[]> {
  const api = desktop();
  if (!api) throw new Error(errText("plugins.desktop"));
  return api.saveSkill(input);
}
export async function setSkillEnabled(id: string, enabled: boolean): Promise<Skill[]> {
  const api = desktop();
  if (!api) throw new Error(errText("plugins.desktop"));
  return api.setSkillEnabled(id, enabled);
}
export async function removeSkill(id: string): Promise<Skill[]> {
  const api = desktop();
  if (!api) throw new Error(errText("plugins.desktop"));
  return api.removeSkill(id);
}
export function watchSkills(cb: (rows: Skill[]) => void): () => void { return desktop()?.onSkills(cb) ?? (() => {}); }
export async function getUpdates(): Promise<UpdateState | null> { return desktop()?.getUpdates() ?? null; }
export async function checkUpdates(): Promise<void> { await desktop()?.checkUpdates(); }
export async function installUpdate(): Promise<void> { await desktop()?.installUpdate(); }
export async function acknowledgeUpdateNotes(): Promise<void> { await desktop()?.acknowledgeUpdateNotes(); }
export function watchUpdates(cb: (state: UpdateState) => void): () => void { return desktop()?.onUpdates(cb) ?? (() => {}); }
export function setAgentBusy(busy: boolean): void { desktop()?.setAgentBusy(busy); }
export type Usage = { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
export async function loadProjects(): Promise<Project[]> {
  return desktop()?.loadProjects() ?? [];
}
export async function saveProjects(projects: Project[]): Promise<void> {
  await desktop()?.saveProjects(projects);
}
export async function openFolder(folder: string): Promise<void> {
  await desktop()?.openFolder(folder);
}
export async function openExternal(url: string): Promise<void> {
  const api = desktop();
  if (api) await api.openExternal(url);
  else window.open(url, "_blank", "noreferrer");
}
export function configureTray(cfg: { closeToTray: boolean; minimizeToTray: boolean; lang: string }): void {
  desktop()?.configureTray(cfg);
}
export function applyZoom(percent: number): void {
  const api = desktop();
  if (api) api.setZoom(percent / 100);
  else document.documentElement.style.zoom = String(percent / 100);
}
export function getZoom(): number {
  return desktop()?.getZoom() ?? 1;
}
export async function chooseProject(): Promise<Project | null> {
  const api = desktop();
  if (!api) throw new Error(errText("err.folders"));
  return api.chooseProject();
}
export async function chooseFiles(): Promise<ContextFile[]> {
  const api = desktop();
  if (!api) throw new Error(errText("err.files"));
  return api.chooseFiles();
}
export async function extractFiles(paths: string[]): Promise<ContextFile[]> {
  const api = desktop();
  if (!api) throw new Error(errText("err.files"));
  return api.extractFiles(paths);
}
export function pathForFile(file: File): string | null {
  const api = desktop();
  if (!api) return null;
  try {
    return api.getPathForFile(file) || null;
  } catch {
    return null;
  }
}
export async function execTool(call: ToolCall, cwd?: string | null): Promise<ToolResult> {
  const api = desktop();
  if (!api) return { ok: false, error: errText("err.agentDesktop") };
  return api.execTool({ name: call.name, args: call.args, cwd: cwd ?? undefined });
}
export async function openPathDefault(file: string): Promise<boolean> {
  return desktop()?.openPathDefault(file) ?? false;
}
export async function showInFolder(file: string): Promise<boolean> {
  return desktop()?.showInFolder(file) ?? false;
}
export async function listArchive(file: string): Promise<ArchiveInfo> {
  const api = desktop();
  if (!api) throw new Error(errText("err.agentDesktop"));
  return api.listArchive(file);
}
export async function readArchiveEntry(file: string, entry: string): Promise<ArchiveEntryData> {
  const api = desktop();
  if (!api) throw new Error(errText("err.agentDesktop"));
  return api.readArchiveEntry(file, entry);
}
export async function extractArchiveEntry(file: string, entry: string, dest: string): Promise<{ path: string; size: number }> {
  const api = desktop();
  if (!api) throw new Error(errText("err.agentDesktop"));
  return api.extractArchiveEntry(file, entry, dest);
}
export async function extractArchiveAll(file: string, dest: string): Promise<{ count: number; bytes: number }> {
  const api = desktop();
  if (!api) throw new Error(errText("err.agentDesktop"));
  return api.extractArchiveAll(file, dest);
}
export async function terminalExec(command: string, cwd?: string | null): Promise<ToolResult> {
  const api = desktop();
  if (!api) return { ok: false, error: errText("err.agentDesktop") };
  return api.terminalExec(command, cwd ?? undefined);
}
export async function countTokens(content: string): Promise<number | null> {
  const api = desktop();
  if (api) return api.tokenize(content);
  return null;
}
export async function getSetupDefaults() {
  return desktop()?.getSetupDefaults() ?? null;
}
export async function getUserName(): Promise<string> {
  return desktop()?.getUserName() ?? "";
}
export function applyServerConfig(ctx: number, threads: number): void {
  desktop()?.configureServer({ ctx, threads });
}
export async function exportThreads(): Promise<boolean> {
  const api = desktop();
  if (api) return api.exportThreads();
  const rows = await loadThreads();
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "byte-ai-chats.json";
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

export type ArchiveEntry = { p: string; size: number; dir: boolean };
export type ArchiveInfo = { kind: string; entries: ArchiveEntry[] };
export type ArchiveEntryData = { content?: string; dataUrl?: string; size?: number; mime?: string };
type DesktopAPI = {
  isDesktop: true;
  listPlugins: () => Promise<PluginConnection[]>;
  connectPlugin: (input: PluginInput) => Promise<void>;
  disconnectPlugin: (id: string) => Promise<void>;
  onPlugins: (cb: (rows: PluginConnection[]) => void) => () => void;
  listSkills: () => Promise<Skill[]>;
  saveSkill: (input: SkillInput) => Promise<Skill[]>;
  setSkillEnabled: (id: string, enabled: boolean) => Promise<Skill[]>;
  removeSkill: (id: string) => Promise<Skill[]>;
  onSkills: (cb: (rows: Skill[]) => void) => () => void;
  getUpdates: () => Promise<UpdateState>;
  checkUpdates: () => Promise<void>;
  installUpdate: () => Promise<void>;
  acknowledgeUpdateNotes: () => Promise<void>;
  onUpdates: (cb: (state: UpdateState) => void) => () => void;
  setAgentBusy: (busy: boolean) => void;
  getStatus: () => Promise<{ ready: boolean; port: number; ai?: boolean }>;
  onStatus: (cb: (s: { ready: boolean; ai?: boolean }) => void) => () => void;
  startChat: (p: { id: string; messages: ChatMessage[]; temperature: number; maxTokens: number }) => void;
  stopChat: (id: string) => void;
  configureServer: (cfg: { ctx: number; threads: number }) => void;
  configureTray: (cfg: { closeToTray: boolean; minimizeToTray: boolean; lang: string }) => void;
  exportThreads: () => Promise<boolean>;
  onToken: (cb: (d: { id: string; token: string }) => void) => () => void;
  onDone: (cb: (d: { id: string }) => void) => () => void;
  onError: (cb: (d: { id: string; message: string }) => void) => () => void;
  onUsage: (cb: (d: { id: string; usage: Usage }) => void) => () => void;
  tokenize: (content: string) => Promise<number | null>;
  chooseFiles: () => Promise<ContextFile[]>;
  extractFiles: (paths: string[]) => Promise<ContextFile[]>;
  execTool: (p: { name: string; args: Record<string, unknown>; cwd?: string }) => Promise<ToolResult>;
  getPathForFile: (file: File) => string;
  loadThreads: () => Promise<unknown[]>;
  saveThreads: (threads: unknown[]) => Promise<boolean>;
  loadProjects: () => Promise<Project[]>;
  saveProjects: (projects: Project[]) => Promise<boolean>;
  openFolder: (folder: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  setZoom: (factor: number) => void;
  getZoom: () => number;
  chooseProject: () => Promise<Project | null>;
  openPathDefault: (file: string) => Promise<boolean>;
  showInFolder: (file: string) => Promise<boolean>;
  listArchive: (file: string) => Promise<ArchiveInfo>;
  readArchiveEntry: (file: string, entry: string) => Promise<ArchiveEntryData>;
  extractArchiveEntry: (file: string, entry: string, dest: string) => Promise<{ path: string; size: number }>;
  extractArchiveAll: (file: string, dest: string) => Promise<{ count: number; bytes: number }>;
  terminalExec: (command: string, cwd?: string) => Promise<ToolResult>;
  getSetupDefaults: () => Promise<{ installId?: string } | null>;
  getUserName: () => Promise<string>;
  listProjectDirectory: (root: string, dir: string, refresh: boolean) => Promise<ProjectDirectory>;
  getProjectRoles: (root: string) => Promise<Record<string, FileRole>>;
  onProjectRoles: (cb: (data: { root: string; roles: Record<string, FileRole> }) => void) => () => void;
};

function desktop(): DesktopAPI | null {
  const api = (window as unknown as { byteAI?: DesktopAPI }).byteAI;
  return api?.isDesktop ? api : null;
}

export type StreamHandlers = {
  onToken: (token: string) => void;
  onDone: () => void;
  onError: (message: string) => void;
  onUsage?: (usage: Usage) => void;
};

export function watchStatus(cb: (ready: boolean, ai?: boolean) => void): () => void {
  const api = desktop();
  if (api) {
    api.getStatus().then((s) => cb(s.ready, s.ai ?? false)).catch(() => cb(false, false));
    return api.onStatus((s) => cb(s.ready, s.ai ?? false));
  }
  // No local inference runtime is bundled; web builds have no provider either.
  cb(false, false);
  return () => {};
}

export function streamChat(
  messages: ChatMessage[],
  temperature: number,
  h: StreamHandlers,
  maxTokens = 2048,
): () => void {
  const api = desktop();
  if (api) {
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `c${Date.now()}${Math.random().toString(16).slice(2)}`;
    const offToken = api.onToken((d) => {
      if (d.id === id) h.onToken(d.token);
    });
    const offDone = api.onDone((d) => {
      if (d.id === id) {
        cleanup();
        h.onDone();
      }
    });
    const offError = api.onError((d) => {
      if (d.id === id) {
        cleanup();
        h.onError(d.message === "AI_NOT_AVAILABLE" ? errText("err.noAi") : d.message);
      }
    });
    const offUsage = api.onUsage((d) => {
      if (d.id === id) h.onUsage?.(d.usage);
    });
    function cleanup() {
      offToken();
      offDone();
      offError();
      offUsage();
    }
    api.startChat({ id, messages, temperature, maxTokens });
    return () => {
      api.stopChat(id);
      cleanup();
    };
  }

  // No inference provider is bundled in this build.
  h.onError(errText("err.noAi"));
  return () => {};
}

const THREADS_KEY = "byteai.threads";

export async function loadThreads<T>(): Promise<T[]> {
  const api = desktop();
  if (api) {
    try {
      const data = await api.loadThreads();
      return Array.isArray(data) ? (data as T[]) : [];
    } catch {
      return [];
    }
  }
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

export async function saveThreads<T>(threads: T[]): Promise<void> {
  const api = desktop();
  if (api) {
    try {
      await api.saveThreads(threads);
    } catch {
      /* ignore */
    }
    return;
  }
  try {
    localStorage.setItem(THREADS_KEY, JSON.stringify(threads));
  } catch {
    /* ignore */
  }
}