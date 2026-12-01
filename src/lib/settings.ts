import { LANG_NAMES, type Lang } from "./i18n";
import { buildAgentPrompt } from "./agent";

export type Theme = "light" | "dark" | "system";
export type Personality = "Friendly" | "Professional" | "Concise";
export type Focus = "coding" | "frontend" | "data" | "study" | "general";
export type Accent = "neutral" | "indigo" | "teal" | "blue" | "violet" | "rose" | "amber" | "green";
export type Font = "inter" | "system" | "mono";
export type { Lang };

export const ACCENTS: { value: Accent; swatch: string }[] = [
  { value: "neutral", swatch: "#111111" },
  { value: "indigo", swatch: "#6366f1" },
  { value: "teal", swatch: "#0d9488" },
  { value: "blue", swatch: "#2563eb" },
  { value: "violet", swatch: "#8b5cf6" },
  { value: "rose", swatch: "#e11d48" },
  { value: "amber", swatch: "#d97706" },
  { value: "green", swatch: "#16a34a" },
];

export const MODELS = [
  { value: "byte-ai-presto", label: "Byte AI Presto 1", descKey: "model.presto.desc" },
  { value: "byte-ai-allegro", label: "Byte AI Allegro 1", descKey: "model.allegro.desc" },
  { value: "byte-ai-andante", label: "Byte AI Andante 1", descKey: "model.andante.desc" },
  { value: "byte-ai-largo", label: "Byte AI Largo 1", descKey: "model.largo.desc" },
] as const;

export type Settings = {
  model: string;
  theme: Theme;
  personality: Personality;
  customInstructions: string;
  defaultEffort: string;
  sendOnEnter: boolean;
  focus: Focus;
  accent: Accent;
  font: Font;
  scale: number;
  compact: boolean;
  lang: Lang;
  ctxSize: number;
  cpuThreads: number;
  maxTokens: number;
  sounds: boolean;
  approval: "ask" | "auto";
  agentSteps: number;
  saveChats: boolean;
  autoOpenPanel: boolean;
  webSearch: boolean;
  showToolOutput: boolean;
  showTokens: boolean;
  askQuestions: boolean;
  closeToTray: boolean;
  minimizeToTray: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  model: "byte-ai-andante",
  theme: "light", personality: "Friendly", customInstructions: "",
  defaultEffort: "Extra high", sendOnEnter: true,
  focus: "coding", accent: "neutral", font: "inter", scale: 100, compact: false,
  lang: "ru", ctxSize: 4096, cpuThreads: 4, maxTokens: 2048,
  sounds: true, approval: "ask", agentSteps: 8,
  saveChats: true, autoOpenPanel: true, webSearch: false, showToolOutput: true, showTokens: true, askQuestions: true,
  closeToTray: true, minimizeToTray: false,
};
const KEY = "byteai.settings";

export function normalizeSettings(raw: Partial<Settings>): Settings {
  return {
    model: MODELS.some(m => m.value === raw.model) ? raw.model! : DEFAULT_SETTINGS.model,
    theme: ["light", "dark", "system"].includes(raw.theme ?? "") ? raw.theme! : DEFAULT_SETTINGS.theme,
    personality: ["Friendly", "Professional", "Concise"].includes(raw.personality ?? "") ? raw.personality! : "Friendly",
    customInstructions: typeof raw.customInstructions === "string" ? raw.customInstructions.slice(0, 4000) : "",
    defaultEffort: ["Extra high", "High", "Medium"].includes(raw.defaultEffort ?? "") ? raw.defaultEffort! : "Extra high",
    sendOnEnter: typeof raw.sendOnEnter === "boolean" ? raw.sendOnEnter : true,
    focus: ["coding", "frontend", "data", "study", "general"].includes(raw.focus ?? "") ? raw.focus! : "coding",
    accent: ACCENTS.some(a => a.value === raw.accent) ? raw.accent! : "neutral",
    font: ["inter", "system", "mono"].includes(raw.font ?? "") ? raw.font! : "inter",
    scale: [90, 100, 110, 120].includes(raw.scale ?? 0) ? raw.scale! : 100,
    compact: raw.compact === true,
    lang: ["ru", "en", "de", "zh"].includes(raw.lang ?? "") ? raw.lang! : "ru",
    ctxSize: [2048, 4096, 8192].includes(raw.ctxSize ?? 0) ? raw.ctxSize! : 4096,
    cpuThreads: [2, 4, 8].includes(raw.cpuThreads ?? 0) ? raw.cpuThreads! : 4,
    maxTokens: [512, 1024, 2048, 4096].includes(raw.maxTokens ?? 0) ? raw.maxTokens! : 2048,
    sounds: raw.sounds !== false,
    approval: raw.approval === "auto" ? "auto" : "ask",
    agentSteps: [4, 8, 12, 16].includes(raw.agentSteps ?? 0) ? raw.agentSteps! : 8,
    saveChats: raw.saveChats !== false,
    autoOpenPanel: raw.autoOpenPanel !== false,
    webSearch: raw.webSearch === true,
    showToolOutput: raw.showToolOutput !== false,
    showTokens: raw.showTokens !== false,
    askQuestions: raw.askQuestions !== false,
    closeToTray: raw.closeToTray !== false,
    minimizeToTray: raw.minimizeToTray === true,
  };
}

export function loadSettings(): Settings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(KEY) || "{}") || {});
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}
export function hasSavedSettings(): boolean {
  return localStorage.getItem(KEY) !== null;
}
export function resolveTheme(theme: Theme): "light" | "dark" {
  return theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
}
const TONE: Record<Personality, string> = {
  Friendly: "Be warm and encouraging.",
  Professional: "Be formal and precise.",
  Concise: "Be brief; answer in as few words as possible.",
};
const FOCUS: Record<Focus, string> = {
  coding: "Focus on correct code, debugging, and software engineering.",
  frontend: "Focus on frontend development, accessibility, CSS and React.",
  data: "Focus on data analysis, Python and SQL. Explain assumptions.",
  study: "Act as a patient tutor: explain concepts and provide small examples.",
  general: "Help with everyday questions. Be honest about your limitations.",
};
export function buildSystemPrompt(base: string, s: Settings, agent = false, skills: string[] = []): string {
  const extra = s.customInstructions.trim();
  const lang = LANG_NAMES[s.lang];
  const skillBlock = skills.length ? `\n\nActive skills — follow them whenever relevant:\n${skills.join("\n\n")}` : "";
  return `${base} ${TONE[s.personality]} The user's primary focus — rely on it the most: ${FOCUS[s.focus]} IMPORTANT: Always write every response in ${lang}, even if the user writes in another language.${agent ? `\n\n${buildAgentPrompt({ webSearch: s.webSearch, askQuestions: s.askQuestions })}` : ""}${skillBlock}${extra ? `\n\nUser custom instructions:\n${extra}` : ""} Remember: respond only in ${lang}.`;
}
