import { useEffect, useRef, useState, type FormEvent } from "react";
import { postAction } from "../lib.ts";
import { useT } from "../i18n.ts";
import { explainIfHostDown, hostDownExplain, isHostDown } from "../host.ts";

const CWD_KEY = "hameau:hire-cwd";

interface Props {
  onClose: () => void;
  /** The new agent's id, once the host started it. */
  onHired: (id: string | null) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** Reports the pending state, so the toggle button can be disabled meanwhile. */
  onPending: (pending: boolean) => void;
}

/** Start a new Claude Code session in the terminal host: it arrives through the portal. */
export function HirePanel({ onClose, onHired, onToast, onPending }: Props) {
  const t = useT();
  const [cwd, setCwd] = useState(() => localStorage.getItem(CWD_KEY) ?? "");
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [pending, setPending] = useState(false);
  const cwdRef = useRef<HTMLInputElement>(null);
  // Hiring starts a session in herdr: without it, say so here rather than fail on submit.
  const hostDown = isHostDown();

  useEffect(() => cwdRef.current?.focus(), []);
  useEffect(() => onPending(pending), [pending, onPending]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pending, onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const dir = cwd.trim();
    if (!dir || pending || hostDown) return;
    localStorage.setItem(CWD_KEY, dir);
    setPending(true);
    try {
      const res = (await postAction({
        action: "hire",
        cwd: dir,
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(prompt.trim() ? { prompt: prompt.trim() } : {}),
      })) as { result?: { id?: string } };
      onToast(t("hire.arrives", { name: name.trim() || t("hire.newcomer") }));
      onHired(res.result?.id ?? null);
    } catch (err) {
      onToast(t("hire.failed", { error: explainIfHostDown((err as Error).message) }), "error");
      setPending(false);
    }
  };

  return (
    <form className="sheet hire-panel" role="dialog" aria-label={t("hire.aria")} onSubmit={submit}>
      <h2>{t("hire.title")}</h2>
      {hostDown && (
        <p className="sheet-note" role="note">
          {hostDownExplain()}
        </p>
      )}
      <label>
        <span>{t("hire.folder")}</span>
        <input
          ref={cwdRef}
          required
          value={cwd}
          placeholder={t("hire.folderPlaceholder")}
          onChange={(e) => setCwd(e.target.value)}
          disabled={pending}
          spellCheck={false}
        />
      </label>
      <label>
        <span>{t("hire.name")} <em>{t("common.optional")}</em></span>
        <input value={name} onChange={(e) => setName(e.target.value)} disabled={pending} />
      </label>
      <label>
        <span>{t("hire.first")} <em>{t("common.optional")}</em></span>
        <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={pending} />
      </label>
      <footer>
        {pending && <span className="hire-wait">{t("app.hiring")}</span>}
        <span className="spacer" />
        <button type="button" className="ghost" onClick={onClose} disabled={pending}>
          {t("common.cancel")}
        </button>
        <button type="submit" className="primary" disabled={pending || !cwd.trim() || hostDown}>
          {t("hire.submit")}
        </button>
      </footer>
    </form>
  );
}
