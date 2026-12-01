import { useEffect, useState } from "react";
import { chooseProject, type Project } from "./lib/chat";
import { ACCENTS, type Focus, type Font, type Settings, type Theme } from "./lib/settings";
import { LANGS, useT } from "./lib/i18n";
import { ByteMark, Dropdown, Flag, Icon, Switch, type DropdownOption, type IconName } from "./ui";

export type OnboardingResult = { name: string; purpose: string; project: Project | null };

const FOCUS_CARDS: { value: Focus; icon: IconName }[] = [
  { value: "coding", icon: "code" },
  { value: "frontend", icon: "layout" },
  { value: "data", icon: "branch" },
  { value: "study", icon: "skills" },
  { value: "general", icon: "info" },
];
const scaleOptions: DropdownOption[] = [90, 100, 110, 120].map(n => ({ value: String(n), label: `${n}%` }));

function useTypewriter(text: string, speed = 22) {
  const [count, setCount] = useState(0);
  useEffect(() => setCount(0), [text]);
  useEffect(() => {
    if (count >= text.length) return;
    const timer = setTimeout(() => setCount(count + 1), speed);
    return () => clearTimeout(timer);
  }, [count, text, speed]);
  return { shown: text.slice(0, count), done: count >= text.length };
}

export default function Onboarding({
  settings,
  onChange,
  defaultName,
  onDone,
}: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  defaultName: string;
  onDone: (result: OnboardingResult) => void;
}) {
  const t = useT();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(defaultName);
  const [purpose, setPurpose] = useState(settings.customInstructions);
  const [project, setProject] = useState<Project | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState("");
  const { shown, done } = useTypewriter(t("ob.welcome"));

  const themeOptions: DropdownOption[] = [
    { value: "light", label: t("theme.light") },
    { value: "dark", label: t("theme.dark") },
    { value: "system", label: t("theme.system") },
  ];
  const fontOptions: DropdownOption[] = [
    { value: "inter", label: "Inter" },
    { value: "system", label: t("font.system") },
    { value: "mono", label: t("font.mono") },
  ];

  useEffect(() => setName(defaultName), [defaultName]);

  async function pickFolder() {
    if (choosing) return;
    setChoosing(true);
    setError("");
    try {
      const picked = await chooseProject();
      if (picked) setProject(picked);
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setChoosing(false);
    }
  }

  function next() {
    if (step < 4) {
      setStep(step + 1);
      return;
    }
    onDone({ name: name.trim() || defaultName || t("ob.friend"), purpose: purpose.trim(), project });
  }

  return (
    <div className="onboard">
      <div className="ob-card">
        {step === 0 && (
          <>
            <ByteMark className="ob-mark" />
            <div className="ob-type" aria-live="polite">
              {shown}
              <span className="ob-caret" />
            </div>
            <label className="ob-name">
              {t("ob.name")}
              <input
                value={name}
                maxLength={40}
                placeholder={defaultName || t("ob.friend")}
                onChange={e => setName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter") next();
                }}
              />
            </label>
          </>
        )}

        {step === 1 && (
          <>
            <h2 className="ob-title">{t("ob.accent")}</h2>
            <p className="ob-sub">{t("ob.accentSub")}</p>
            <div className="ob-cards accents">
              {ACCENTS.map(a => (
                <button
                  key={a.value}
                  type="button"
                  className={`ob-card-btn ${settings.accent === a.value ? "on" : ""}`}
                  onClick={() => onChange({ accent: a.value })}
                >
                  <span className="ob-swatch" style={{ background: a.swatch }} />
                  <strong>{t(`accent.${a.value}`)}</strong>
                </button>
              ))}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="ob-title">{t("ob.folder")}</h2>
            <p className="ob-sub">{t("ob.folderSub")}</p>
            <button type="button" className={`ob-folder ${project ? "on" : ""}`} onClick={pickFolder} disabled={choosing}>
              <Icon name="folder" size={18} />
              <span>
                {project ? project.name : t("ob.folderPick")}
                <small>{project ? project.path : t("ob.folderSkip")}</small>
              </span>
            </button>
            {error && <div className="project-error">{error}</div>}
          </>
        )}

        {step === 3 && (
          <>
            <h2 className="ob-title">{t("ob.focus")}</h2>
            <p className="ob-sub">{t("ob.focusSub")}</p>
            <div className="ob-cards">
              {FOCUS_CARDS.map(f => (
                <button
                  key={f.value}
                  type="button"
                  className={`ob-card-btn ${settings.focus === f.value ? "on" : ""}`}
                  onClick={() => onChange({ focus: f.value })}
                >
                  <Icon name={f.icon} size={17} />
                  <strong>{t(`focus.${f.value}`)}</strong>
                  <small>{t(`focus.${f.value}.sub`)}</small>
                </button>
              ))}
            </div>
            <textarea
              className="ob-textarea"
              rows={3}
              value={purpose}
              maxLength={4000}
              placeholder={t("ob.purpose")}
              onChange={e => setPurpose(e.target.value)}
            />
          </>
        )}

        {step === 4 && (
          <>
            <h2 className="ob-title">{t("ob.extra")}</h2>
            <p className="ob-sub">{t("ob.extraSub")}</p>
            <div className="set-list">
              <div className="set-card">
                <div className="set-copy">
                  <strong>{t("ob.theme")}</strong>
                  <small>{t("ob.themeSub")}</small>
                </div>
                <Dropdown value={settings.theme} options={themeOptions} onChange={v => onChange({ theme: v as Theme })} placement="bottom" className="set-dropdown" />
              </div>
              <div className="set-card">
                <div className="set-copy">
                  <strong>{t("ob.font")}</strong>
                  <small>{t("ob.fontSub")}</small>
                </div>
                <Dropdown value={settings.font} options={fontOptions} onChange={v => onChange({ font: v as Font })} placement="bottom" className="set-dropdown" />
              </div>
              <div className="set-card">
                <div className="set-copy">
                  <strong>{t("ob.scale")}</strong>
                  <small>{t("ob.scaleSub")}</small>
                </div>
                <Dropdown value={String(settings.scale)} options={scaleOptions} onChange={v => onChange({ scale: Number(v) })} placement="bottom" className="set-dropdown" />
              </div>
              <div className="set-card">
                <div className="set-copy">
                  <strong>{t("ob.compact")}</strong>
                  <small>{t("ob.compactSub")}</small>
                </div>
                <Switch checked={settings.compact} onChange={v => onChange({ compact: v })} label={t("ob.compact")} />
              </div>
            </div>
          </>
        )}
      </div>

      <div className="ob-foot">
        <div className="ob-dots" aria-hidden="true">
          {[0, 1, 2, 3, 4].map(i => (
            <span key={i} className={i === step ? "on" : ""} />
          ))}
        </div>
        <div className="ob-actions">
          {step > 0 && (
            <button type="button" className="ob-back" onClick={() => setStep(step - 1)}>
              {t("ob.back")}
            </button>
          )}
          <button type="button" className="ob-next" onClick={next} disabled={step === 0 && !done && shown.length === 0}>
            {step === 4 ? t("ob.finish") : t("ob.next")}
          </button>
        </div>
      </div>

      <div className="ob-langs" role="group" aria-label={t("set.language")}>
        {LANGS.map(l => (
          <button
            key={l.value}
            type="button"
            className={`ob-lang ${settings.lang === l.value ? "on" : ""}`}
            title={l.label}
            aria-label={l.label}
            aria-pressed={settings.lang === l.value}
            onClick={() => onChange({ lang: l.value })}
          >
            <Flag lang={l.value} />
          </button>
        ))}
      </div>
    </div>
  );
}