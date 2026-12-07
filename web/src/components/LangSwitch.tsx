import { LANGS, setLang, useLang, useT } from "../i18n.ts";

/** FR / EN: the choice is remembered (localStorage and the cookie shared with the village site). */
export function LangSwitch({ className }: { className?: string }) {
  const current = useLang();
  const t = useT();
  return (
    <div className={`lang-switch ${className ?? ""}`} role="group" aria-label={t("lang.switch")}>
      {LANGS.map((l) => (
        <button key={l} type="button" lang={l} aria-pressed={l === current} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
