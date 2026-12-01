import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { LANGS, useT, type Lang } from "./lib/i18n";

export type IconName =
  | "archive"
  | "arrow"
  | "automation"
  | "back"
  | "bot"
  | "branch"
  | "check"
  | "chevron"
  | "clock"
  | "clip"
  | "code"
  | "commit"
  | "compose"
  | "copy"
  | "dots"
  | "download"
  | "droplet"
  | "file"
  | "folder"
  | "globe"
  | "image"
  | "info"
  | "layout"
  | "link"
  | "menu"
  | "mic"
  | "monitor"
  | "panel"
  | "pencil"
  | "pin"
  | "plugins"
  | "plus"
  | "pr"
  | "refresh"
  | "search"
  | "settings"
  | "shield"
  | "skills"
  | "sliders"
  | "stop"
  | "table"
  | "terminal"
  | "thread"
  | "trash"
  | "tray"
  | "warn"
  | "win-close"
  | "win-max"
  | "win-min"
  | "x";

const icons: Record<IconName, ReactNode> = {
  download: (
    <>
      <path d="M12 4v10M8 10l4 4 4-4" />
      <path d="M5 19h14" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  archive: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 9h8M9 13h6" />
    </>
  ),
  arrow: <path d="M12 19V5m0 0-6 6m6-6 6 6" />,
  automation: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l-2.5 2.5" />
    </>
  ),
  back: <path d="M19 12H5m0 0 6 6m-6-6 6-6" />,
  bot: (
    <>
      <rect x="5" y="8" width="14" height="11" rx="3" />
      <path d="M12 8V5.5" />
      <circle cx="12" cy="4.5" r="1.2" />
      <path d="M9.5 12.5v.5m5-.5v.5M9 16h6" />
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="18" cy="6" r="2" />
      <circle cx="6" cy="19" r="2" />
      <path d="M6 7v10M8 9c5 0 4-3 8-3" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m8 10 4 4 4-4" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4l2.5 2.5" />
    </>
  ),
  clip: <path d="m21.4 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />,
  code: <path d="m9 8-4 4 4 4m6-8 4 4-4 4" />,
  commit: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M3 12h6m6 0h6" />
    </>
  ),
  compose: (
    <>
      <path d="M11 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5" />
      <path d="M18.4 3.6a2 2 0 0 1 2.8 2.8L13 14.6l-3.6.9.9-3.6 8.1-8.3Z" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </>
  ),
  dots: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  droplet: <path d="M12 3.5s6 6.4 6 10.2a6 6 0 0 1-12 0C6 9.9 12 3.5 12 3.5Z" />,
  file: (
    <>
      <path d="M6 3h8l4 4v14H6V3Z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </>
  ),
  folder: (
    <path d="M3 7.5h7l2 2h9v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.5Zm0 0V6a2 2 0 0 1 2-2h5l2 2h4" />
  ),
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m5 17 4.5-4.5 3 3L16 12l3 3" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 11v5M12 8v.5" />
    </>
  ),
  layout: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M9 4v16" />
    </>
  ),
  link: (
    <path d="m9.5 14.5 5-5M10.8 6.8l1.7-1.7a3.6 3.6 0 0 1 5.1 5.1l-1.7 1.7M13.2 17.2l-1.7 1.7a3.6 3.6 0 0 1-5.1-5.1l1.7-1.7" />
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
    </>
  ),
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </>
  ),
  panel: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M15 4v16" />
    </>
  ),
  pencil: <path d="m4 20 1.2-4.2L16.6 4.4a2 2 0 0 1 2.8 2.8L8 18.6 4 20Z" />,
  pin: <path d="M12 17v5M9 3h6l1 7 2 2H6l2-2 1-7Z" />,
  plugins: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  pr: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M6 8.5v7M18 15.5V11a3 3 0 0 0-3-3h-3m0 0 2.5-2.5M12 8l2.5 2.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4v4h-4" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 5 5.5v5.6c0 4.3 2.9 7.4 7 9.4 4.1-2 7-5.1 7-9.4V5.5L12 3Z" />
      <path d="m9 11.5 2 2 4-4" />
    </>
  ),
  skills: (
    <>
      <path d="m12 3 2.1 4.9L19 10l-4.9 2.1L12 17l-2.1-4.9L5 10l4.9-2.1L12 3Z" />
      <path d="m19 16 .8 1.8 1.7.7-1.7.8L19 21l-.8-1.7-1.7-.8 1.7-.7L19 16Z" />
    </>
  ),
  stop: <rect x="7" y="7" width="10" height="10" rx="1.5" />,
  table: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M4 10h16M4 14.5h16M10 5v14" />
    </>
  ),
  terminal: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 8h9m6 0h1M4 16h3m6 0h7" />
      <circle cx="16" cy="8" r="2.5" />
      <circle cx="10" cy="16" r="2.5" />
    </>
  ),
  thread: (
    <>
      <path d="M6 5h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V9" />
      <path d="m13 7 4-4m0 0v4m0-4h-4" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V5h6v2m-8 0 1 13h8l1-13" />,
  tray: (
    <>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>
  ),
  warn: (
    <>
      <path d="M12 4 2.8 19.5h18.4L12 4Z" />
      <path d="M12 10v4M12 17v.5" />
    </>
  ),
  "win-close": <path d="M6 6l12 12M18 6L6 18" />,
  "win-max": <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  "win-min": <path d="M6 12h12" />,
};

export function Icon({ name, size = 17 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}

export function ByteMark({ className = "codex-mark" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path
        clipRule="evenodd"
        d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z"
      />
    </svg>
  );
}

export type DropdownOption = { value: string; label: string; description?: string };

const FLAG_STAR =
  "M0 -1 L0.2245 -0.309 L0.951 -0.309 L0.363 0.118 L0.588 0.809 L0 0.382 L-0.588 0.809 L-0.363 0.118 L-0.951 -0.309 L-0.2245 -0.309 Z";

export function Flag({ lang }: { lang: Lang }) {
  const clip = "flag" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg className="flag" width="20" height="14" viewBox="0 0 20 14" aria-hidden="true">
      <clipPath id={clip}>
        <rect width="20" height="14" rx="2.5" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        {lang === "ru" && (
          <>
            <rect width="20" height="14" fill="#fff" />
            <rect y="4.67" width="20" height="4.67" fill="#0039a6" />
            <rect y="9.33" width="20" height="4.67" fill="#d52b1e" />
          </>
        )}
        {lang === "de" && (
          <>
            <rect width="20" height="14" fill="#000" />
            <rect y="4.67" width="20" height="4.67" fill="#dd0000" />
            <rect y="9.33" width="20" height="4.67" fill="#ffce00" />
          </>
        )}
        {lang === "en" && (
          <>
            <rect width="20" height="14" fill="#012169" />
            <path d="M0 0l20 14M20 0L0 14" stroke="#fff" strokeWidth="2.8" />
            <path d="M0 0l20 14M20 0L0 14" stroke="#C8102E" strokeWidth="1.2" />
            <path d="M10 0v14M0 7h20" stroke="#fff" strokeWidth="4.6" />
            <path d="M10 0v14M0 7h20" stroke="#C8102E" strokeWidth="2.6" />
          </>
        )}
        {lang === "zh" && (
          <>
            <rect width="20" height="14" fill="#de2910" />
            <path d={FLAG_STAR} transform="translate(3.6,3.6) scale(2.4)" fill="#ffde00" />
            <path d={FLAG_STAR} transform="translate(7.4,1.6) scale(0.8)" fill="#ffde00" />
            <path d={FLAG_STAR} transform="translate(9,3.4) scale(0.8)" fill="#ffde00" />
            <path d={FLAG_STAR} transform="translate(9,5.6) scale(0.8)" fill="#ffde00" />
            <path d={FLAG_STAR} transform="translate(7.4,7.2) scale(0.8)" fill="#ffde00" />
          </>
        )}
      </g>
    </svg>
  );
}

export function LangFlags({ value, onChange }: { value: Lang; onChange: (v: Lang) => void }) {
  const t = useT();
  return (
    <div className="lang-flags" role="group" aria-label={t("set.language")}>
      {LANGS.map(l => (
        <button
          type="button"
          key={l.value}
          className={`lang-flag ${value === l.value ? "on" : ""}`}
          aria-pressed={value === l.value}
          title={l.label}
          onClick={() => onChange(l.value)}
        >
          <Flag lang={l.value} />
        </button>
      ))}
    </div>
  );
}

export function Dropdown({
  value,
  options,
  onChange,
  placement = "top",
  className = "",
  icon,
}: {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  placement?: "top" | "bottom";
  className?: string;
  icon?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const t = useT();
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div className={`dropdown ${open ? "is-open" : ""} ${className}`} ref={rootRef}>
      <button
        type="button"
        className="dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {icon}
        <span>{selected.label}</span>
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className={`dropdown-menu ${placement}`} role="listbox" aria-label={t("dropdown.choose")}>
          {options.map((option) => (
            <button
              type="button"
              role="option"
              aria-selected={option.value === value}
              className="dropdown-option"
              key={option.value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <span className="option-check">
                {option.value === value && <Icon name="check" size={14} />}
              </span>
              <span className="option-copy">
                <strong>{option.label}</strong>
                {option.description && <small>{option.description}</small>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

type WindowApi = {
  isDesktop?: boolean;
  minimize?: () => void;
  toggleMaximize?: () => void;
  close?: () => void;
};

function windowApi(): WindowApi | null {
  const api = (window as unknown as { byteAI?: WindowApi }).byteAI;
  return api?.isDesktop ? api : null;
}

export function WindowControls() {
  const api = windowApi();
  const t = useT();
  if (!api) return null;
  return (
    <div className="window-controls">
      <button type="button" aria-label={t("win.min")} onClick={() => api.minimize?.()}>
        <Icon name="win-min" size={14} />
      </button>
      <button type="button" aria-label={t("win.max")} onClick={() => api.toggleMaximize?.()}>
        <Icon name="win-max" size={13} />
      </button>
      <button type="button" className="wc-close" aria-label={t("win.close")} onClick={() => api.close?.()}>
        <Icon name="win-close" size={14} />
      </button>
    </div>
  );
}

export function DragStrip() {
  if (!windowApi()) return null;
  return <div className="drag-strip" aria-hidden="true" />;
}

export function Thinking({ startedAt, waiting }: { startedAt: number; waiting: boolean }) {
  const t = useT();
  const [elapsed, setElapsed] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))), 1000);
    return () => clearInterval(timer);
  }, [startedAt, waiting]);
  return (
    <div className={`thinking-status ${waiting ? "waiting" : ""}`} role="status">
      {waiting && <span className="thinking-dot" />}
      <span className="thinking-label">{waiting ? t("thinking.preparing") : t("thinking.answer")}</span>
      {waiting && <span className="thinking-time">{t("thinking.sec", { n: elapsed })}</span>}
    </div>
  );
}