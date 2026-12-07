import { useState } from "react";
import { postAction } from "../lib.ts";
import { useT } from "../i18n.ts";

interface Props {
  /** "Plus tard": the card goes away for good; the "!" on Réglages stays as the reminder. */
  onLater: () => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}

/**
 * First launch without hooks: a card on the scene instead of the settings opening by themselves over
 * it. Same action as Réglages → Installer les hooks; the card disappears on its own once the
 * service reports the hooks installed.
 */
export function HooksCard({ onLater, onToast }: Props) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const install = async () => {
    setBusy(true);
    try {
      await postAction({ action: "hooks", install: true });
      onToast(t("setup.hooksInstalled"));
    } catch (e) {
      onToast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="hooks-card" aria-labelledby="hooks-card-title">
      <h2 id="hooks-card-title">{t("setup.hooksCardTitle")}</h2>
      <p>{t("setup.hooksCardText")}</p>
      <footer>
        <button type="button" className="primary" disabled={busy} onClick={() => void install()}>
          {t("setup.install")}
        </button>
        <button type="button" className="link" onClick={onLater}>
          {t("setup.later")}
        </button>
      </footer>
    </section>
  );
}
