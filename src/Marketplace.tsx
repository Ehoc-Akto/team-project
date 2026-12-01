import { useEffect, useMemo, useRef, useState } from "react";
import {
  connectPlugin, disconnectPlugin, isDesktop, listPlugins, listSkills, openExternal,
  removeSkill, saveSkill, setSkillEnabled, watchPlugins, watchSkills,
  type PluginConnection, type PluginInput, type Skill,
} from "./lib/chat";
import { loadSettings } from "./lib/settings";
import { useT, type Lang } from "./lib/i18n";
import { Icon, Switch, type IconName } from "./ui";
import githubIcon from "./assets/services/github.svg?raw";
import gitlabIcon from "./assets/services/gitlab.svg?raw";
import linearIcon from "./assets/services/linear.svg?raw";
import notionIcon from "./assets/services/notion.svg?raw";
import sentryIcon from "./assets/services/sentry.svg?raw";
import jiraIcon from "./assets/services/jira.svg?raw";
import discordIcon from "./assets/services/discord.svg?raw";
import trelloIcon from "./assets/services/trello.svg?raw";

type Kind = "plugin" | "skill" | "connector";
type Entry = {
  id: string; kind: Kind; name: string; icon?: string; glyph?: IconName;
  desc: Record<Lang, string>; cats: string[];
  fresh?: boolean; featured?: boolean; verified?: boolean;
  url?: string; auth?: PluginInput["auth"]; body?: string; custom?: boolean;
};

const D = (ru: string, en: string, de: string, zh: string): Record<Lang, string> => ({ ru, en, de, zh });

const CATALOG: Entry[] = [
  { id: "context7", kind: "plugin", name: "Context7", glyph: "code", verified: true, fresh: true, featured: true, cats: ["coding", "docs"], url: "https://mcp.context7.com/mcp", auth: "none", desc: D("Актуальная документация библиотек прямо в ответах модели.", "Up-to-date library documentation inside model answers.", "Aktuelle Bibliotheksdokumentation direkt in Modellantworten.", "在模型回答中注入最新的库文档。") },
  { id: "deepwiki", kind: "plugin", name: "DeepWiki", glyph: "thread", verified: true, fresh: true, cats: ["coding", "docs"], url: "https://mcp.deepwiki.com/mcp", auth: "none", desc: D("Вики-обзоры любых GitHub-репозиториев: архитектура и примеры.", "Wiki-style overviews of any GitHub repository: architecture and examples.", "Wiki-Übersichten beliebiger GitHub-Repositories: Architektur und Beispiele.", "任意 GitHub 仓库的维基式概览：架构与示例。") },
  { id: "gitmcp", kind: "plugin", name: "GitMCP", glyph: "branch", verified: true, cats: ["coding", "docs"], url: "https://gitmcp.io/docs", auth: "none", desc: D("Документация любого репозитория GitHub без установки.", "Documentation of any GitHub repository without installing anything.", "Dokumentation jedes GitHub-Repositories ohne Installation.", "无需安装即可获取任意 GitHub 仓库的文档。") },
  { id: "mslearn", kind: "plugin", name: "Microsoft Learn", glyph: "layout", verified: true, featured: true, cats: ["docs", "coding"], url: "https://learn.microsoft.com/api/mcp", auth: "none", desc: D("Официальные справки Microsoft: .NET, Azure, Windows.", "Official Microsoft references: .NET, Azure, Windows.", "Offizielle Microsoft-Referenzen: .NET, Azure, Windows.", "微软官方参考：.NET、Azure、Windows。") },
  { id: "cloudflare", kind: "plugin", name: "Cloudflare Docs", glyph: "globe", verified: true, cats: ["docs"], url: "https://docs.mcp.cloudflare.com/mcp", auth: "none", desc: D("Документация Workers, KV и R2 для edge-разработки.", "Workers, KV and R2 documentation for edge development.", "Workers-, KV- und R2-Dokumentation für Edge-Entwicklung.", "面向边缘开发的 Workers、KV 与 R2 文档。") },
  { id: "huggingface", kind: "plugin", name: "Hugging Face", glyph: "bot", verified: true, fresh: true, featured: true, cats: ["data"], url: "https://huggingface.co/mcp", auth: "none", desc: D("Поиск моделей, датасетов и Spaces по всему Hub.", "Search models, datasets and Spaces across the Hub.", "Modelle, Datasets und Spaces im gesamten Hub durchsuchen.", "在整个 Hub 中搜索模型、数据集与 Spaces。") },
  { id: "github", kind: "connector", name: "GitHub", icon: githubIcon, verified: true, featured: true, cats: ["devops"], url: "https://github.com", auth: "token", desc: D("Репозитории, issues и pull requests через MCP.", "Repositories, issues and pull requests over MCP.", "Repositories, Issues und Pull Requests über MCP.", "通过 MCP 访问仓库、issue 与 pull request。") },
  { id: "gitlab", kind: "connector", name: "GitLab", icon: gitlabIcon, verified: true, cats: ["devops"], url: "https://gitlab.com", auth: "token", desc: D("Проекты, merge requests и CI GitLab.", "GitLab projects, merge requests and CI.", "GitLab-Projekte, Merge Requests und CI.", "GitLab 项目、合并请求与 CI。") },
  { id: "sentry", kind: "connector", name: "Sentry", icon: sentryIcon, verified: true, fresh: true, cats: ["devops"], url: "https://sentry.io", auth: "token", desc: D("Ошибки и трассировки продакшена в чате.", "Production errors and traces inside the chat.", "Produktionsfehler und Traces im Chat.", "在聊天中查看生产环境错误与追踪。") },
  { id: "linear", kind: "connector", name: "Linear", icon: linearIcon, verified: true, fresh: true, cats: ["productivity"], url: "https://linear.app", auth: "oauth", desc: D("Задачи и циклы команды прямо из чата.", "Team issues and cycles straight from the chat.", "Team-Issues und Zyklen direkt aus dem Chat.", "直接在聊天中处理团队任务与周期。") },
  { id: "notion", kind: "connector", name: "Notion", icon: notionIcon, verified: true, featured: true, cats: ["productivity"], url: "https://notion.so", auth: "oauth", desc: D("Страницы и базы знаний Notion как контекст.", "Notion pages and knowledge bases as context.", "Notion-Seiten und Wissensbasen als Kontext.", "将 Notion 页面与知识库作为上下文。") },
  { id: "jira", kind: "connector", name: "Jira", icon: jiraIcon, verified: true, cats: ["productivity"], url: "https://www.atlassian.com/software/jira", auth: "oauth", desc: D("Тикеты Jira: поиск, статусы, комментарии.", "Jira tickets: search, statuses, comments.", "Jira-Tickets: Suche, Status, Kommentare.", "Jira 工单：搜索、状态与评论。") },
  { id: "trello", kind: "connector", name: "Trello", icon: trelloIcon, verified: true, cats: ["productivity"], url: "https://trello.com", auth: "token", desc: D("Доски и карточки Trello без переключения окон.", "Trello boards and cards without switching windows.", "Trello-Boards und Karten ohne Fensterwechsel.", "无需切换窗口即可查看 Trello 看板与卡片。") },
  { id: "discord", kind: "connector", name: "Discord", icon: discordIcon, verified: true, fresh: true, cats: ["im"], url: "https://discord.com", auth: "token", desc: D("Сообщения и каналы сообщества в помощнике.", "Community messages and channels in the assistant.", "Community-Nachrichten und Kanäle im Assistenten.", "在助手中查看社区消息与频道。") },
  { id: "sk-review", kind: "skill", name: "Code Review", glyph: "commit", verified: true, featured: true, cats: ["coding", "review"], desc: D("Построчное ревью диффов с рисками и минимальными правками.", "Line-by-line diff review with risks and minimal fixes.", "Zeilenweises Diff-Review mit Risiken und minimalen Fixes.", "逐行审查差异，给出风险与最小修改。"), body: "Review the provided diff or file line by line. List concrete risks (bugs, security, performance) with severity, then suggest minimal fixes. Never rewrite whole files without asking." },
  { id: "sk-tests", kind: "skill", name: "Unit Tests", glyph: "check", verified: true, fresh: true, cats: ["coding", "review"], desc: D("Юнит-тесты в стиле проекта: happy path, края, отказ.", "Unit tests in the project's style: happy path, edges, failure.", "Unit-Tests im Projektstil: Happy Path, Grenzen, Fehlerfall.", "按项目风格编写单元测试：正常路径、边界与失败用例。"), body: "When asked to test code, write runnable unit tests with the project's existing framework and naming style. Cover the happy path, edge cases and one failure case. Run them if a test command exists." },
  { id: "sk-commits", kind: "skill", name: "Conventional Commits", glyph: "branch", verified: true, cats: ["coding"], desc: D("Сообщения коммитов в формате type(scope): summary.", "Commit messages in type(scope): summary format.", "Commit-Nachrichten im Format type(scope): summary.", "以 type(scope): summary 格式撰写提交信息。"), body: "Write commit messages in Conventional Commits format: type(scope): summary under 72 characters, optional body explaining why. Match the repository's existing language." },
  { id: "sk-security", kind: "skill", name: "Security Audit", glyph: "shield", verified: true, featured: true, cats: ["security", "review"], desc: D("Аудит по OWASP Top 10 с файлом, строкой и патчем.", "OWASP Top 10 audit with file, line and a concrete patch.", "OWASP-Top-10-Audit mit Datei, Zeile und konkretem Patch.", "按 OWASP Top 10 审计，给出文件、行号与补丁。"), body: "Audit code for OWASP Top 10 issues: injection, XSS, secrets in logs, unsafe deserialization, path traversal. Report file:line, impact and a concrete patch. Do not run destructive commands." },
  { id: "sk-docs", kind: "skill", name: "Doc Writer", glyph: "file", verified: true, cats: ["content"], desc: D("README и справки: быстрый старт, таблицы, примеры.", "READMEs and references: quick start, tables, examples.", "READMEs und Referenzen: Schnellstart, Tabellen, Beispiele.", "README 与参考文档：快速开始、表格与示例。"), body: "Write clear README-style documentation: purpose, quick start, configuration table, examples. Keep sentences short; prefer tables over prose for options." },
  { id: "sk-sql", kind: "skill", name: "SQL Helper", glyph: "table", verified: true, fresh: true, cats: ["data"], desc: D("Разбор запросов, индексы и параметризация значений.", "Query explanations, indexes and parameterized values.", "Query-Erklärungen, Indizes und parametrisierte Werte.", "解析查询、推荐索引并参数化取值。"), body: "Help with SQL: explain queries step by step, propose indexes for slow plans, and always parameterize values. State the dialect you assume." },
  { id: "sk-ui", kind: "skill", name: "UI Polish", glyph: "layout", verified: true, featured: true, cats: ["design", "coding"], desc: D("Сетка, контраст, фокус-кольца и ровные ряды карточек.", "Grid, contrast, focus rings and uniform card rows.", "Raster, Kontrast, Fokusringe und gleichmäßige Kartenreihen.", "网格、对比度、焦点环与整齐的卡片行。"), body: "Polish interfaces: consistent spacing scale, readable contrast, focus rings, rounded surfaces and hover feedback. Never stretch content to fill gaps; keep grid rows uniform." },
  { id: "sk-tutor", kind: "skill", name: "Simple Tutor", glyph: "skills", verified: true, cats: ["study"], desc: D("Аналогия, минимальный пример и проверочный вопрос.", "One analogy, a minimal example and a check question.", "Eine Analogie, ein Minimalbeispiel und eine Kontrollfrage.", "一个类比、一个最小示例与一个检查问题。"), body: "Explain concepts like a patient tutor: one short analogy, then a minimal example, then one check-question. Adapt depth to the user's answers." },
  { id: "sk-refactor", kind: "skill", name: "Safe Refactor", glyph: "sliders", verified: true, cats: ["coding", "review"], desc: D("Мелкие шаги с инвариантами и списком перепроверок.", "Small steps with invariants and a re-test list.", "Kleine Schritte mit Invarianten und Retest-Liste.", "小步重构，声明不变量并列出复测项。"), body: "Refactor in small behavior-preserving steps. Before each step state the invariant; after it, list what to re-test. Never mix refactor with feature changes." },
];

const CATS: Record<Kind, string[]> = {
  plugin: ["coding", "docs", "data"],
  connector: ["devops", "productivity", "im", "design"],
  skill: ["coding", "review", "security", "content", "data", "design", "study"],
};
const TABS: Kind[] = ["plugin", "skill", "connector"];
const CUSTOM_DESC = D("Пользовательское подключение MCP.", "Custom MCP connection.", "Eigene MCP-Verbindung.", "自定义 MCP 连接。");
const CUSTOM_SKILL_DESC = D("Ваш скилл с собственными инструкциями.", "Your own skill with custom instructions.", "Eigener Skill mit eigenen Anweisungen.", "包含自定义指令的个人技能。");

export function MarketplaceView() {
  const t = useT();
  const lang = loadSettings().lang;
  const [tab, setTab] = useState<Kind>("plugin");
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("new");
  const [installedOnly, setInstalledOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [connections, setConnections] = useState<PluginConnection[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [form, setForm] = useState<PluginInput | null>(null);
  const [token, setToken] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [skillForm, setSkillForm] = useState<{ id?: string; name: string; body: string } | null>(null);
  const [detail, setDetail] = useState<Entry | null>(null);
  const attempt = useRef(0);
  const desktop = isDesktop();

  async function reload() {
    setError("");
    try {
      const [rows, sk] = await Promise.all([listPlugins(), listSkills()]);
      setConnections(rows);
      setSkills(sk);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }
  useEffect(() => {
    let active = true;
    const offP = watchPlugins(rows => { if (active) setConnections(rows); });
    const offS = watchSkills(rows => { if (active) setSkills(rows); });
    listPlugins().then(rows => { if (active) setConnections(rows); }).catch(() => {});
    listSkills().then(rows => { if (active) setSkills(rows); }).catch(() => {});
    return () => { active = false; offP(); offS(); attempt.current++; };
  }, []);

  const entries = useMemo(() => {
    const base = CATALOG.filter(e => e.kind === tab);
    if (tab === "skill") {
      return [...base, ...skills.filter(s => s.custom).map((s): Entry => ({
        id: s.id, kind: "skill" as Kind, name: s.name, glyph: "skills" as IconName,
        desc: CUSTOM_SKILL_DESC, cats: [], body: s.body, custom: true,
      }))];
    }
    return [...base, ...connections.filter(c => !CATALOG.some(e => e.id === c.id)).map((c): Entry => ({
      id: c.id, kind: tab, name: c.name, glyph: "plugins" as IconName,
      desc: CUSTOM_DESC, cats: [], custom: true,
    }))];
  }, [tab, connections, skills]);

  const installedIds = useMemo(() => new Set(tab === "skill" ? skills.map(s => s.id) : connections.map(c => c.id)), [tab, skills, connections]);
  const q = query.trim().toLowerCase();
  const filtered = entries.filter(e =>
    (!q || e.name.toLowerCase().includes(q) || e.desc[lang].toLowerCase().includes(q)) &&
    (!installedOnly || installedIds.has(e.id)) &&
    (cat === "new" || e.cats.includes(cat)));
  const sectionsMode = !q && !installedOnly && cat === "new";
  const sections = sectionsMode ? [
    { id: "new", items: entries.filter(e => e.fresh) },
    { id: "featured", items: entries.filter(e => e.featured) },
    ...CATS[tab].map(c => ({ id: c, items: entries.filter(e => e.cats.includes(c)) })),
  ].filter(s => s.items.length > 0) : [];

  function openConnect(entry?: Entry) {
    const saved = entry ? connections.find(c => c.id === entry.id) : undefined;
    setError("");
    setToken("");
    setForm({
      id: entry?.id ?? `mcp-${crypto.randomUUID()}`,
      name: saved?.name ?? entry?.name ?? "",
      url: saved?.url ?? entry?.url ?? "",
      auth: saved?.auth ?? entry?.auth ?? "oauth",
    });
  }
  async function install(entry: Entry) {
    setError("");
    try { await saveSkill({ id: entry.id, name: entry.name, body: entry.body ?? "" }); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  async function disconnect(id: string) {
    setError("");
    try { await disconnectPlugin(id); setConnections(await listPlugins()); setDetail(null); }
    catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  async function cancelConnect() {
    attempt.current++;
    const id = pending ? form?.id : null;
    setPending(false);
    setToken("");
    setForm(null);
    setError("");
    if (id) await disconnect(id);
  }
  async function connect() {
    if (!form || pending) return;
    const current = ++attempt.current;
    setPending(true);
    setError("");
    try {
      await connectPlugin({ ...form, token: token || undefined });
      if (attempt.current !== current) return;
      setConnections(await listPlugins());
      setForm(null);
      setToken("");
    } catch (err) {
      if (attempt.current === current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (attempt.current === current) setPending(false);
    }
  }
  async function saveCustomSkill() {
    if (!skillForm) return;
    setError("");
    try {
      await saveSkill({ id: skillForm.id, name: skillForm.name, body: skillForm.body, custom: !skillForm.id });
      setSkillForm(null);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  function pick(entry: Entry) {
    setError("");
    if (tab === "skill") {
      if (installedIds.has(entry.id)) setDetail(entry);
      else void install(entry);
      return;
    }
    if (connections.some(c => c.id === entry.id)) setDetail(entry);
    else openConnect(entry);
  }
  function logo(entry: Entry, size: number) {
    if (!entry.icon) return <Icon name={entry.glyph ?? "plugins"} size={size} />;
    const mask = `url("data:image/svg+xml,${encodeURIComponent(entry.icon)}")`;
    return <span className="mk-mask" style={{ WebkitMaskImage: mask, maskImage: mask }} aria-hidden="true" />;
  }
  function card(entry: Entry) {
    const installed = installedIds.has(entry.id);
    const conn = connections.find(c => c.id === entry.id);
    const sk = skills.find(s => s.id === entry.id);
    const connecting = conn?.status === "connecting";
    return (
      <button type="button" className={`mk-card ${installed ? "on" : ""}`} key={entry.id} onClick={() => pick(entry)}>
        <span className={`mk-logo ${entry.kind}`}>{logo(entry, 22)}</span>
        <span className="mk-copy">
          <span className="mk-name">
            <strong>{conn?.name || sk?.name || entry.name}</strong>
            {entry.verified && <span className="mk-verified" title={t("mk.verified")}><Icon name="check" size={9} /></span>}
          </span>
          <small className={conn?.error ? "connection-error" : ""}>
            {conn?.error ? conn.error : entry.desc[lang]}
          </small>
        </span>
        {installed ? <span className="mk-installed" title={t("mk.installedOne")}><Icon name="check" size={14} /></span>
          : connecting ? <span className="tg-spin" /> : null}
      </button>
    );
  }

  const detailSkill = detail ? skills.find(s => s.id === detail.id) : undefined;
  const detailConn = detail ? connections.find(c => c.id === detail.id) : undefined;

  return (
    <div className="section-page mk-page">
      <div className="mk-inner">
        <div className="mk-top">
          <div className="mk-tabs" role="tablist" aria-label={t("mk.discovery")}>
            {TABS.map(k => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""}
                onClick={() => { setTab(k); setCat("new"); setQuery(""); setInstalledOnly(false); setDetail(null); }}>
                {t(`mk.tab.${k}`)}
              </button>
            ))}
          </div>
          <div className="mk-tools">
            <button type="button" className="mk-icon" title={t("mk.refresh")} aria-label={t("mk.refresh")} onClick={() => void reload()}>
              <Icon name="refresh" size={15} />
            </button>
            <div className="mk-search">
              <Icon name="search" size={14} />
              <input value={query} placeholder={t("mk.search")} aria-label={t("mk.search")} onChange={e => setQuery(e.target.value)} />
            </div>
            <button type="button" className={`mk-chip ${installedOnly ? "on" : ""}`} aria-pressed={installedOnly} onClick={() => setInstalledOnly(v => !v)}>
              {t("mk.installed")} {installedIds.size}
            </button>
            <button type="button" className="mk-add" disabled={!desktop} onClick={() => { setError(""); if (tab === "skill") setSkillForm({ name: "", body: "" }); else openConnect(); }}>
              <Icon name="plus" size={14} />
              {t(`mk.add.${tab}`)}
            </button>
          </div>
        </div>

        <div className="mk-hero">
          <div className="mk-hero-copy">
            <div className="mk-hero-line">
              {t("mk.discovery")}
              <span className={`mk-hero-ico ${tab}`}><Icon name={tab === "skill" ? "skills" : tab === "connector" ? "globe" : "plugins"} size={14} /></span>
              <b className={`mk-hero-tab ${tab}`}>{t(`mk.tab.${tab}`)}</b>
            </div>
            <h1>{t("mk.with")} {CATS[tab].slice(0, 3).map(c => t(`mk.cat.${c}`)).join(", ")}</h1>
          </div>
          <div className="mk-hero-art" aria-hidden="true">
            <span className="mk-float f1"><Icon name="code" size={15} /></span>
            <span className="mk-float f2"><Icon name="skills" size={15} /></span>
            <span className="mk-float f3"><Icon name="globe" size={15} /></span>
            <span className="mk-float f4"><Icon name="plugins" size={15} /></span>
          </div>
        </div>

        <div className="mk-cats" role="tablist" aria-label={t("mk.cats")}>
          {["new", "featured", ...CATS[tab]].map(c => (
            <button key={c} type="button" className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{t(`mk.cat.${c}`)}</button>
          ))}
        </div>

        {error && !form && !skillForm && <p className="connection-error" role="alert">{error}</p>}
        {!desktop && <p className="section-sub">{t("plugins.desktop")}</p>}

        <div className="mk-scroll">
          {sectionsMode ? sections.map(sec => (
            <section className="mk-sec" key={sec.id}>
              <h2>{t(`mk.cat.${sec.id}`)}</h2>
              <div className="mk-grid">{(expanded[sec.id] ? sec.items : sec.items.slice(0, 6)).map(card)}</div>
              {sec.items.length > 6 && (
                <button type="button" className="mk-more" aria-expanded={!!expanded[sec.id]}
                  onClick={() => setExpanded(prev => ({ ...prev, [sec.id]: !prev[sec.id] }))}>
                  <span className="mk-more-icons">{sec.items.slice(0, 3).map(e => <span key={e.id}>{logo(e, 11)}</span>)}</span>
                  {t(expanded[sec.id] ? "mk.viewLess" : "mk.viewMore")}
                  <span className={`tg-chev ${expanded[sec.id] ? "open" : ""}`}><Icon name="chevron" size={12} /></span>
                </button>
              )}
            </section>
          )) : filtered.length > 0 ? (
            <div className="mk-grid flat">{filtered.map(card)}</div>
          ) : (
            <div className="section-hint">{t("mk.empty")}</div>
          )}
        </div>
      </div>

      {form && <div className="modal-scrim" onKeyDown={e => { if (e.key === "Escape") void cancelConnect(); }}>
        <form className="modal connection-form" role="dialog" aria-modal="true" aria-labelledby="connection-title" onSubmit={e => { e.preventDefault(); void connect(); }}>
          <strong id="connection-title">{t("plugins.configure")}</strong>
          <label>{t("plugins.name")}<input autoFocus required maxLength={80} value={form.name} disabled={pending} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>{t("plugins.url")}<input type="url" required value={form.url} disabled={pending} onChange={e => setForm({ ...form, url: e.target.value })} /></label>
          <small>{t("plugins.urlHint")}</small>
          <label>{t("plugins.auth")}<select value={form.auth} disabled={pending} onChange={e => setForm({ ...form, auth: e.target.value as PluginInput["auth"] })}>
            <option value="oauth">{t("plugins.oauth")}</option><option value="token">{t("plugins.token")}</option><option value="none">{t("plugins.none")}</option>
          </select></label>
          {form.auth === "token" && <><label>{t("plugins.token")}<input type="password" autoComplete="off" value={token} disabled={pending} placeholder={connections.some(row => row.id === form.id && row.auth === "token") ? t("plugins.savedToken") : ""} onChange={e => setToken(e.target.value)} /></label><small>{t("plugins.tokenHint")}</small></>}
          {pending && <p role="status">{t(form.auth === "oauth" ? "plugins.pendingAuth" : "plugins.connecting")}</p>}
          {error && <p className="connection-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="modal-cancel" onClick={() => void cancelConnect()}>{t("modal.cancel")}</button><button type="submit" className="modal-primary" disabled={pending}>{t(pending ? "plugins.connecting" : "plugins.connect")}</button></div>
        </form>
      </div>}

      {skillForm && <div className="modal-scrim" onKeyDown={e => { if (e.key === "Escape") setSkillForm(null); }}>
        <form className="modal connection-form" role="dialog" aria-modal="true" aria-labelledby="skill-title" onSubmit={e => { e.preventDefault(); void saveCustomSkill(); }}>
          <strong id="skill-title">{t("mk.skillNew")}</strong>
          <label>{t("plugins.name")}<input autoFocus required maxLength={80} value={skillForm.name} onChange={e => setSkillForm({ ...skillForm, name: e.target.value })} /></label>
          <label>{t("mk.skillBody")}<textarea rows={8} required maxLength={8000} value={skillForm.body} onChange={e => setSkillForm({ ...skillForm, body: e.target.value })} /></label>
          <small>{t("mk.skillBodyHint")}</small>
          {error && <p className="connection-error" role="alert">{error}</p>}
          <div className="modal-actions"><button type="button" className="modal-cancel" onClick={() => setSkillForm(null)}>{t("modal.cancel")}</button><button type="submit" className="modal-primary">{t("mk.install")}</button></div>
        </form>
      </div>}

      {detail && <div className="modal-scrim" onMouseDown={() => setDetail(null)}>
        <div className="modal mk-detail" role="dialog" aria-modal="true" onMouseDown={e => e.stopPropagation()}>
          <strong>{detailConn?.name || detailSkill?.name || detail.name}</strong>
          {tab === "skill" ? <>
            <pre className="mk-body">{detailSkill?.body ?? detail.body}</pre>
            <div className="mk-detail-row">
              <span>{t("mk.enable")}</span>
              <Switch checked={detailSkill?.enabled ?? false} label={t("mk.enable")}
                onChange={v => { void setSkillEnabled(detail.id, v).catch(err => setError(err instanceof Error ? err.message : String(err))); }} />
            </div>
            {error && <p className="connection-error" role="alert">{error}</p>}
            <div className="modal-actions">
              <button type="button" className="modal-cancel" onClick={() => { void removeSkill(detail.id).then(() => setDetail(null)).catch(err => setError(err instanceof Error ? err.message : String(err))); }}>{t("mk.uninstall")}</button>
              <button type="button" className="modal-primary" onClick={() => setDetail(null)}>{t("updates.notesClose")}</button>
            </div>
          </> : <>
            <p className="section-sub">
              {t(`plugins.${detailConn?.status ?? "disconnected"}`)}
              {detailConn?.status === "connected" ? ` · ${t("plugins.tools", { count: detailConn.toolCount })}` : ""}
            </p>
            {detailConn?.error && <p className="connection-error" role="alert">{detailConn.error}</p>}
            <div className="modal-actions">
              {detail.url && <button type="button" className="modal-cancel" onClick={() => void openExternal(detail.url!)}>{t("mk.site")}</button>}
              <button type="button" className="modal-cancel" onClick={() => { setDetail(null); openConnect(detail); }}>{t("plugins.configure")}</button>
              <button type="button" className="modal-danger" onClick={() => void disconnect(detail.id)}>{t("plugins.disconnect")}</button>
              <button type="button" className="modal-primary" onClick={() => setDetail(null)}>{t("updates.notesClose")}</button>
            </div>
          </>}
        </div>
      </div>}
    </div>
  );
}