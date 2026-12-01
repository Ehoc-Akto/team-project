import { useEffect, useMemo, useState } from "react";
import { openExternal } from "./lib/chat";
import { useT } from "./lib/i18n";
import { Dropdown, Icon, Switch, type DropdownOption } from "./ui";

export type SearchThread = {
  id: string;
  title: string;
  updatedAt: number;
  archived?: boolean;
  messages: { role: string; content: string }[];
};

export function SearchView({ threads, onOpen }: { threads: SearchThread[]; onOpen: (id: string) => void }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out: { id: string; title: string; snippet: string; at: number }[] = [];
    for (const th of threads) {
      if (th.archived) continue;
      const titleHit = th.title.toLowerCase().includes(q);
      let snippet = "";
      let at = th.updatedAt;
      for (const m of th.messages) {
        const idx = m.content.toLowerCase().indexOf(q);
        if (idx >= 0) {
          const start = Math.max(0, idx - 40);
          snippet = (start > 0 ? "…" : "") + m.content.slice(start, idx + q.length + 80).replace(/\s+/g, " ") + "…";
          break;
        }
      }
      if (titleHit || snippet) out.push({ id: th.id, title: th.title, snippet: snippet || t("search.titleHit"), at });
      if (out.length >= 30) break;
    }
    return out;
  }, [query, threads, t]);

  return (
    <div className="section-page">
      <div className="section-inner">
        <h1>{t("nav.search")}</h1>
        <div className="search-box">
          <Icon name="search" size={16} />
          <input
            autoFocus
            value={query}
            placeholder={t("search.placeholder")}
            onChange={e => setQuery(e.target.value)}
            aria-label={t("search.placeholder")}
          />
          {query && (
            <button type="button" aria-label={t("modal.cancel")} onClick={() => setQuery("")}>
              <Icon name="win-close" size={13} />
            </button>
          )}
        </div>
        {!query.trim() ? (
          <div className="section-hint">{t("search.hint")}</div>
        ) : results.length === 0 ? (
          <div className="section-hint">{t("search.empty")}</div>
        ) : (
          <div className="search-results">
            {results.map(r => (
              <button type="button" className="search-row" key={r.id} onClick={() => onOpen(r.id)}>
                <Icon name="thread" size={15} />
                <span className="search-copy">
                  <strong>{r.title}</strong>
                  <small>{r.snippet}</small>
                </span>
                <Icon name="arrow" size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type PR = { number: number; title: string; author: string; created: string; url: string; draft: boolean };
const REPO_KEY = "byteai.githubRepo";

export function PullRequestsView() {
  const t = useT();
  const [repo, setRepo] = useState(() => localStorage.getItem(REPO_KEY) || "");
  const [draft, setDraft] = useState(repo);
  const [rows, setRows] = useState<PR[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load(name: string) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(name)) {
      setError(t("pr.error"));
      setRows(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`https://api.github.com/repos/${name}/pulls?state=open&per_page=30`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as { number: number; title: string; user?: { login?: string }; created_at: string; html_url: string; draft?: boolean }[];
      setRows(
        json.map(p => ({
          number: p.number,
          title: p.title,
          author: p.user?.login ?? "",
          created: p.created_at,
          url: p.html_url,
          draft: !!p.draft,
        })),
      );
    } catch {
      setError(t("pr.error"));
      setRows(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (repo) void load(repo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo]);

  function save() {
    const name = draft.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/, "");
    setRepo(name);
    try {
      localStorage.setItem(REPO_KEY, name);
    } catch {
      /* private mode */
    }
  }

  return (
    <div className="section-page">
      <div className="section-inner">
        <h1>{t("nav.pr")}</h1>
        <p className="section-sub">{t("pr.sub")}</p>
        <form
          className="pr-repo"
          onSubmit={e => {
            e.preventDefault();
            save();
          }}
        >
          <Icon name="branch" size={15} />
          <input value={draft} placeholder={t("pr.repoPlaceholder")} onChange={e => setDraft(e.target.value)} aria-label={t("pr.repoPlaceholder")} />
          <button type="submit" className="set-btn" disabled={!draft.trim()}>{t("pr.save")}</button>
          {repo && (
            <button type="button" className="pr-refresh" title={t("pr.refresh")} aria-label={t("pr.refresh")} onClick={() => void load(repo)}>
              <Icon name="refresh" size={14} />
            </button>
          )}
        </form>
        {!repo ? (
          <div className="section-hint">{t("pr.none")}</div>
        ) : loading ? (
          <div className="section-hint">{t("pr.loading")}</div>
        ) : error ? (
          <div className="section-hint error">{error}</div>
        ) : rows && rows.length === 0 ? (
          <div className="section-hint">{t("pr.empty")}</div>
        ) : (
          <div className="pr-list">
            {(rows ?? []).map(p => (
              <button type="button" className="pr-row" key={p.number} title={t("pr.open")} onClick={() => void openExternal(p.url)}>
                <span className={`pr-state ${p.draft ? "draft" : ""}`}>
                  <Icon name="pr" size={16} />
                </span>
                <span className="pr-copy">
                  <strong>{p.title}</strong>
                  <small>
                    #{p.number} · {p.author} · {new Date(p.created).toLocaleDateString()}
                    {p.draft ? ` · ${t("pr.draft")}` : ""}
                  </small>
                </span>
                <Icon name="link" size={14} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export type Automation = {
  id: string;
  name: string;
  prompt: string;
  schedule: "hourly" | "daily" | "weekly";
  enabled: boolean;
  lastRun: number;
};
export const SCHEDULE_MS: Record<Automation["schedule"], number> = {
  hourly: 3600_000,
  daily: 86_400_000,
  weekly: 604_800_000,
};

export function AutomationsView({
  items,
  onCreate,
  onUpdate,
  onDelete,
  onRun,
}: {
  items: Automation[];
  onCreate: (a: Omit<Automation, "id" | "lastRun">) => void;
  onUpdate: (id: string, patch: Partial<Automation>) => void;
  onDelete: (id: string) => void;
  onRun: (a: Automation) => void;
}) {
  const t = useT();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [schedule, setSchedule] = useState<Automation["schedule"]>("daily");
  const scheduleOptions: DropdownOption[] = [
    { value: "hourly", label: t("auto.hourly") },
    { value: "daily", label: t("auto.daily") },
    { value: "weekly", label: t("auto.weekly") },
  ];

  function create() {
    if (!name.trim() || !prompt.trim()) return;
    onCreate({ name: name.trim(), prompt: prompt.trim(), schedule, enabled: true });
    setName("");
    setPrompt("");
    setCreating(false);
  }

  return (
    <div className="section-page">
      <div className="section-inner">
        <div className="section-head">
          <div>
            <h1>{t("nav.automations")}</h1>
            <p className="section-sub">{t("auto.sub")}</p>
          </div>
          <button type="button" className="set-btn" onClick={() => setCreating(v => !v)}>
            <Icon name="plus" size={14} />
            {t("auto.new")}
          </button>
        </div>
        {creating && (
          <div className="auto-form">
            <input value={name} maxLength={80} placeholder={t("auto.namePlaceholder")} onChange={e => setName(e.target.value)} aria-label={t("auto.name")} />
            <textarea rows={3} value={prompt} placeholder={t("auto.promptPlaceholder")} onChange={e => setPrompt(e.target.value)} aria-label={t("auto.prompt")} />
            <div className="auto-form-foot">
              <Dropdown value={schedule} options={scheduleOptions} onChange={v => setSchedule(v as Automation["schedule"])} placement="bottom" className="set-dropdown" />
              <button type="button" className="set-btn" disabled={!name.trim() || !prompt.trim()} onClick={create}>
                {t("auto.create")}
              </button>
            </div>
          </div>
        )}
        {items.length === 0 && !creating ? (
          <div className="section-hint">{t("auto.empty")}</div>
        ) : (
          <div className="auto-list">
            {items.map(a => (
              <div className={`auto-card ${a.enabled ? "" : "off"}`} key={a.id}>
                <span className="auto-icon">
                  <Icon name="automation" size={17} />
                </span>
                <div className="auto-copy">
                  <strong>{a.name}</strong>
                  <small>{a.prompt}</small>
                  <span className="auto-meta">
                    {t(`auto.${a.schedule}`)} · {t("auto.next", { time: new Date(a.lastRun + SCHEDULE_MS[a.schedule]).toLocaleString() })}
                  </span>
                </div>
                <div className="auto-actions">
                  <button type="button" className="ta" title={t("auto.runNow")} aria-label={t("auto.runNow")} onClick={() => onRun(a)}>
                    <Icon name="refresh" size={14} />
                  </button>
                  <button type="button" className="ta" title={t("auto.delete")} aria-label={t("auto.delete")} onClick={() => onDelete(a.id)}>
                    <Icon name="trash" size={14} />
                  </button>
                  <Switch checked={a.enabled} onChange={v => onUpdate(a.id, { enabled: v })} label={t("auto.enabled")} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}