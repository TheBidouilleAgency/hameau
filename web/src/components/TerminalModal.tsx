import { useEffect, useState } from "react";
import { LazyTerminal } from "./LazyTerminal.tsx";
import { useT } from "../i18n.ts";

interface Props {
  agentId: string;
  title: string;
  onClose: () => void;
}

/** Full-width colored terminal mirror, on top of the chat. */
export function TerminalModal({ agentId, title, onClose }: Props) {
  const t = useT();
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    // The terminal is on top of everything: Esc closes it, and only it (the window's own Esc
    // handlers would also leave the dialogue and close the panels below).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={t("term.aria", { title })} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>{title}</strong>
          <span className="muted small">{t("common.readonly")}</span>
          <span className="spacer" />
          <label className="toggle">
            <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> {t("term.follow")}
          </label>
          <button type="button" className="ghost icon" onClick={onClose} aria-label={t("common.close")}>✕</button>
        </div>
        <LazyTerminal agentId={agentId} follow={follow} />
      </div>
    </div>
  );
}
