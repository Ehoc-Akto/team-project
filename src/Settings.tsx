import { useEffect, useState } from "react";
import { ByteMark, Dropdown, Icon, LangFlags, Switch, type DropdownOption, type IconName } from "./ui";
import { ACCENTS, DEFAULT_SETTINGS, MODELS, type Accent, type Focus, type Font, type Personality, type Settings, type Theme } from "./lib/settings";
import { exportThreads, watchStatus } from "./lib/chat";
import { useT } from "./lib/i18n";

const CATEGORIES: { id: string; key: string; icon: IconName }[] = [
  { id: "general", key: "set.general", icon: "settings" },
  { id: "appearance", key: "set.appearance", icon: "layout" },
  { id: "personalization", key: "set.personalization", icon: "skills" },
  { id: "models", key: "set.models", icon: "code" },
  { id: "agent", key: "set.agent", icon: "bot" },
  { id: "tray", key: "set.tray", icon: "tray" },
  { id: "advanced", key: "set.advanced", icon: "sliders" },
  { id: "about", key: "set.about", icon: "info" },
];

const scaleOptions: DropdownOption[] = [90, 100, 110, 120].map(n => ({ value: String(n), label: `${n}%` }));

function Row({
  title,
  sub,
  control,
}: {
  title: string;
  sub: string;
  control: React.ReactNode;
}) {
  return (
    <div className="set-card">
      <div className="set-copy">
        <strong>{title}</strong>
        <small>{sub}</small>
      </div>
      {control}
    </div>
  );
}

export default function SettingsView({
  settings,
  onChange,
  onClose,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [cat, setCat] = useState("general");
  const [draft, setDraft] = useState(settings.customInstructions);
  const [saved, setSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const [exported, setExported] = useState(false);
  const label = t(CATEGORIES.find((c) => c.id === cat)?.key ?? "set.general");

  useEffect(() => watchStatus(setReady), []);

  async function doExport() {
    if (!(await exportThreads())) return;
    setExported(true);
    setTimeout(() => setExported(false), 1600);
  }

  function resetSettings() {
    if (!window.confirm(t("set.resetConfirm"))) return;
    onChange({ ...DEFAULT_SETTINGS, lang: settings.lang });
    setDraft("");
    setSaved(false);
  }

  const themeOptions: DropdownOption[] = [
    { value: "light", label: t("theme.light") },
    { value: "dark", label: t("theme.dark") },
    { value: "system", label: t("theme.system") },
  ];
  const personalityOptions: DropdownOption[] = [
    { value: "Friendly", label: t("person.Friendly") },
    { value: "Professional", label: t("person.Professional") },
    { value: "Concise", label: t("person.Concise") },
  ];
  const effortOptions: DropdownOption[] = [
    { value: "Extra high", label: t("effort.extra") },
    { value: "High", label: t("effort.high") },
    { value: "Medium", label: t("effort.medium") },
  ];
  const modelOptions: DropdownOption[] = MODELS.map(m => ({
    value: m.value,
    label: m.label,
    description: t(m.descKey),
  }));
  const focusOptions: DropdownOption[] = [
    { value: "coding", label: t("focus.coding") },
    { value: "frontend", label: t("focus.frontend") },
    { value: "data", label: t("focus.data") },
    { value: "study", label: t("focus.study") },
    { value: "general", label: t("focus.general") },
  ];
  const accentOptions: DropdownOption[] = ACCENTS.map(a => ({ value: a.value, label: t(`accent.${a.value}`) }));
  const fontOptions: DropdownOption[] = [
    { value: "inter", label: "Inter" },
    { value: "system", label: t("font.system") },
    { value: "mono", label: t("font.mono") },
  ];
  const ctxOptions: DropdownOption[] = [2048, 4096, 8192].map(n => ({ value: String(n), label: String(n) }));
  const threadOptions: DropdownOption[] = [2, 4, 8].map(n => ({ value: String(n), label: String(n) }));
  const maxTokensOptions: DropdownOption[] = [512, 1024, 2048, 4096].map(n => ({ value: String(n), label: String(n) }));
  const approvalOptions: DropdownOption[] = [
    { value: "ask", label: t("set.approval.ask"), description: t("approval.ask.desc") },
    { value: "auto", label: t("set.approval.auto"), description: t("approval.auto.desc") },
  ];
  const stepOptions: DropdownOption[] = [4, 8, 12, 16].map(n => ({ value: String(n), label: String(n) }));

  return (
    <div className="settings-shell">
      <aside className="settings-nav">
        <button className="settings-back" onClick={onClose}>
          <Icon name="back" size={16} />
          <span>{t("set.back")}</span>
        </button>
        <nav aria-label={t("sidebar.settings")}>
          {CATEGORIES.map((c) => (
            <button key={c.id} className={cat === c.id ? "active" : ""} onClick={() => setCat(c.id)}>
              <Icon name={c.icon} size={16} />
              <span>{t(c.key)}</span>
            </button>
          ))}
        </nav>
      </aside>

      <main className="settings-body">
        <h1>{label}</h1>

        {cat === "general" && (
          <div className="set-list">
            <Row
              title={t("set.language")}
              sub={t("set.languageSub")}
              control={<LangFlags value={settings.lang} onChange={v => onChange({ lang: v })} />}
            />
            <Row
              title={t("set.sendEnter")}
              sub={t("set.sendEnterSub")}
              control={
                <Switch
                  checked={settings.sendOnEnter}
                  onChange={(v) => onChange({ sendOnEnter: v })}
                  label={t("set.sendEnter")}
                />
              }
            />
            <Row
              title={t("set.saveChats")}
              sub={t("set.saveChatsSub")}
              control={<Switch checked={settings.saveChats} onChange={v => onChange({ saveChats: v })} label={t("set.saveChats")} />}
            />
          </div>
        )}

        {cat === "appearance" && (
          <div className="set-list">
            <Row title={t("set.accent")} sub={t("set.accentSub")} control={
              <Dropdown value={settings.accent} options={accentOptions} onChange={v => onChange({ accent: v as Accent })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.font")} sub={t("set.fontSub")} control={
              <Dropdown value={settings.font} options={fontOptions} onChange={v => onChange({ font: v as Font })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.scale")} sub={t("set.scaleSub")} control={
              <Dropdown value={String(settings.scale)} options={scaleOptions} onChange={v => onChange({ scale: Number(v) })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.compact")} sub={t("set.compactSub")} control={
              <Switch checked={settings.compact} onChange={v => onChange({ compact: v })} label={t("set.compact")} />
            } />
            <Row
              title={t("set.theme")}
              sub={t("set.themeSub")}
              control={
                <Dropdown
                  value={settings.theme}
                  options={themeOptions}
                  onChange={(v) => onChange({ theme: v as Theme })}
                  placement="bottom"
                  className="set-dropdown"
                />
              }
            />
          </div>
        )}

        {cat === "personalization" && (
          <div className="set-list">
            <Row title={t("set.focus")} sub={t("set.focusSub")} control={
              <Dropdown value={settings.focus} options={focusOptions} onChange={v => onChange({ focus: v as Focus })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row
              title={t("set.personality")}
              sub={t("set.personalitySub")}
              control={
                <Dropdown
                  value={settings.personality}
                  options={personalityOptions}
                  onChange={(v) => onChange({ personality: v as Personality })}
                  placement="bottom"
                  className="set-dropdown"
                />
              }
            />
            <Row title={t("set.askQuestions")} sub={t("set.askQuestionsSub")} control={
              <Switch checked={settings.askQuestions} onChange={v => onChange({ askQuestions: v })} label={t("set.askQuestions")} />
            } />
            <div className="set-block">
              <div className="set-copy">
                <strong>{t("set.custom")}</strong>
                <small>{t("set.customSub")}</small>
              </div>
              <textarea
                className="set-textarea"
                rows={10}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSaved(false);
                }}
                placeholder={t("set.customPlaceholder")}
              />
              <div className="set-block-foot">
                <button
                  className="set-save"
                  onClick={() => {
                    onChange({ customInstructions: draft });
                    setSaved(true);
                  }}
                >
                  {saved ? t("set.saved") : t("set.save")}
                </button>
              </div>
            </div>
          </div>
        )}

        {cat === "models" && (
          <div className="set-list">
            <Row
              title={t("set.model")}
              sub={t("set.modelSub")}
              control={
                <Dropdown
                  value={settings.model}
                  options={modelOptions}
                  onChange={v => onChange({ model: v })}
                  placement="bottom"
                  className="set-dropdown"
                />
              }
            />
            <Row
              title={t("set.effort")}
              sub={t("set.effortSub")}
              control={
                <Dropdown
                  value={settings.defaultEffort}
                  options={effortOptions}
                  onChange={(v) => onChange({ defaultEffort: v })}
                  placement="bottom"
                  className="set-dropdown"
                />
              }
            />
            <div className="set-note">{t("set.contextNote", { n: settings.ctxSize })}</div>
          </div>
        )}

        {cat === "agent" && (
          <div className="set-list">
            <Row title={t("set.approval")} sub={t("set.approvalSub")} control={
              <Dropdown value={settings.approval} options={approvalOptions} onChange={v => onChange({ approval: v as "ask" | "auto" })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.steps")} sub={t("set.stepsSub")} control={
              <Dropdown value={String(settings.agentSteps)} options={stepOptions} onChange={v => onChange({ agentSteps: Number(v) })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.sounds")} sub={t("set.soundsSub")} control={
              <Switch checked={settings.sounds} onChange={v => onChange({ sounds: v })} label={t("set.sounds")} />
            } />
            <Row title={t("set.autoOpen")} sub={t("set.autoOpenSub")} control={
              <Switch checked={settings.autoOpenPanel} onChange={v => onChange({ autoOpenPanel: v })} label={t("set.autoOpen")} />
            } />
            <Row title={t("set.webSearch")} sub={t("set.webSearchSub")} control={
              <Switch checked={settings.webSearch} onChange={v => onChange({ webSearch: v })} label={t("set.webSearch")} />
            } />
            <Row title={t("set.toolOutput")} sub={t("set.toolOutputSub")} control={
              <Switch checked={settings.showToolOutput} onChange={v => onChange({ showToolOutput: v })} label={t("set.toolOutput")} />
            } />
          </div>
        )}

        {cat === "tray" && (
          <div className="set-list">
            <Row title={t("set.trayClose")} sub={t("set.trayCloseSub")} control={
              <Switch checked={settings.closeToTray} onChange={v => onChange({ closeToTray: v })} label={t("set.trayClose")} />
            } />
            <Row title={t("set.trayMin")} sub={t("set.trayMinSub")} control={
              <Switch checked={settings.minimizeToTray} onChange={v => onChange({ minimizeToTray: v })} label={t("set.trayMin")} />
            } />
            <div className="set-note">{t("set.trayNote")}</div>
          </div>
        )}

        {cat === "advanced" && (
          <div className="set-list">
            <Row title={t("set.ctx")} sub={t("set.ctxSub")} control={
              <Dropdown value={String(settings.ctxSize)} options={ctxOptions} onChange={v => onChange({ ctxSize: Number(v) })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.threads")} sub={t("set.threadsSub")} control={
              <Dropdown value={String(settings.cpuThreads)} options={threadOptions} onChange={v => onChange({ cpuThreads: Number(v) })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.maxTokens")} sub={t("set.maxTokensSub")} control={
              <Dropdown value={String(settings.maxTokens)} options={maxTokensOptions} onChange={v => onChange({ maxTokens: Number(v) })}
                placement="bottom" className="set-dropdown" />
            } />
            <Row title={t("set.showTokens")} sub={t("set.showTokensSub")} control={
              <Switch checked={settings.showTokens} onChange={v => onChange({ showTokens: v })} label={t("set.showTokens")} />
            } />
            <div className="set-note">{t("set.restartNote")}</div>
            <Row title={t("set.export")} sub={t("set.exportSub")} control={
              <button type="button" className="set-btn" onClick={doExport}>
                {exported ? t("set.saved") : t("set.exportBtn")}
              </button>
            } />
            <Row title={t("set.reset")} sub={t("set.resetSub")} control={
              <button type="button" className="set-btn" onClick={resetSettings}>{t("set.resetBtn")}</button>
            } />
            <div className="set-info">
              <div className="set-info-row"><span>{t("set.infoStatus")}</span><b>{ready ? t("status.ready") : t("status.noAi")}</b></div>
              <div className="set-info-row"><span>{t("set.infoModel")}</span><b>{t("status.noAi")}</b></div>
              <div className="set-info-row"><span>{t("set.infoCtx")}</span><b>{settings.ctxSize}</b></div>
            </div>
          </div>
        )}

        {cat === "about" && (
          <div className="set-list">
            <div className="set-about">
              <ByteMark className="about-mark" />
              <div className="set-copy">
                <strong>Byte AI</strong>
                <small>{t("set.version")}</small>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}