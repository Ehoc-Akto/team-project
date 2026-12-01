import { useMemo } from "react";
import { compactDiff, diffStats, lineDiff } from "./lib/diff";
import type { ToolDiff } from "./lib/chat";
import { useT } from "./lib/i18n";

export default function DiffView({ diff, onOpen }: { diff: ToolDiff; onOpen?: (path: string) => void }) {
  const t = useT();
  const all = useMemo(() => lineDiff(diff.oldText, diff.newText), [diff]);
  const rows = useMemo(() => compactDiff(all), [all]);
  const stats = useMemo(() => diffStats(all), [all]);
  return (
    <div className="diff">
      <div className="diff-head">
        {onOpen ? (
          <button type="button" className="diff-path" title={diff.path} onClick={() => onOpen(diff.path)}>{diff.path}</button>
        ) : (
          <span className="diff-path" title={diff.path}>{diff.path}</span>
        )}
        <span className="diff-add">+{stats.added}</span>
        <span className="diff-del">−{stats.removed}</span>
      </div>
      <div className="diff-body">
        {rows.map((r, i) =>
          r.type === "gap" ? (
            <div className="diff-gap" key={i}>{t("diff.unchanged", { n: r.count })}</div>
          ) : (
            <div className={`diff-line ${r.type}`} key={i}>
              <span className="diff-sign">{r.type === "add" ? "+" : r.type === "del" ? "−" : ""}</span>
              <span className="diff-text">{r.text || " "}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}