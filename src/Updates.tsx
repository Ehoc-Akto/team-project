import { useEffect, useState } from "react";
import { acknowledgeUpdateNotes, checkUpdates, getUpdates, installUpdate, watchUpdates, type UpdateState } from "./lib/chat";
import { useT } from "./lib/i18n";
import { Icon } from "./ui";

export function useUpdates() {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    let active = true;
    let received = false;
    const off = watchUpdates(next => { received = true; if (active) setState(next); });
    getUpdates().then(next => { if (active && !received) setState(next); }).catch(() => {});
    return () => { active = false; off(); };
  }, []);
  return state;
}

export function SidebarUpdate({ state, busy }: { state: UpdateState | null; busy: boolean }) {
  const t = useT();
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  if (!state) return null;
  const pending = state.status === "downloading" || state.status === "installing";
  const checking = state.status === "checking";
  const label = state.available ? t("updates.download")
    : pending ? t(`updates.${state.status}`, { progress: state.progress })
    : checking ? t("updates.checking")
    : t("updates.check");
  async function click() {
    if (!state) return;
    setError("");
    if (state.available) {
      if (busy) return;
      if (!window.confirm(t("updates.confirm", { version: state.available.version }))) return;
      try { await installUpdate(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
      return;
    }
    if (pending || checking) return;
    setChecked(false);
    try { await checkUpdates(); setChecked(true); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
  }
  return <div className="sidebar-update">
    <button type="button" className={`sidebar-settings update-btn ${state.available ? "available" : ""}`}
      disabled={pending || checking || (busy && !!state.available)}
      title={busy && state.available ? t("updates.busy") : state.available ? t("updates.available", { version: state.available.version }) : t("updates.check")}
      onClick={() => void click()}>
      <span className={checking ? "spin" : ""}><Icon name="refresh" size={16} /></span>
      <span>{label}</span>
    </button>
    {pending && <progress max={100} value={state.progress} aria-label={label} />}
    {checked && !state.available && state.status === "idle" && !error && <small className="update-status" role="status">{t("updates.upToDate")}</small>}
    {(error || state.error) && <small className="connection-error" role="alert">{error || state.error}</small>}
  </div>;
}

export function ReleaseNotes({ state }: { state: UpdateState | null }) {
  const t = useT();
  const [error, setError] = useState("");
  if (!state?.releaseNotes) return null;
  return <div className="modal-scrim">
    <div className="modal release-notes" role="dialog" aria-modal="true" aria-labelledby="release-notes-title">
      <strong id="release-notes-title">{t("updates.notesTitle", { version: state.releaseNotes.version })}</strong>
      <pre>{state.releaseNotes.notes}</pre>
      {(error || state.error) && <p className="connection-error" role="alert">{error || state.error}</p>}
      <div className="modal-actions"><button type="button" className="modal-primary" disabled={state.status === "checking"} onClick={async () => {
        try { await acknowledgeUpdateNotes(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
      }}>{t("updates.notesClose")}</button></div>
    </div>
  </div>;
}