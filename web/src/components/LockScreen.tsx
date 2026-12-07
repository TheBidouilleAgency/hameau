import { useAuth } from "../auth.ts";
import { useT } from "../i18n.ts";
import { Logo } from "./Logo.tsx";

/**
 * Shown when the page has no session: typed by hand (http://127.0.0.1:7420), signed out, a token
 * rotated, a session older than 7 days, or an expired code. The page can't open itself: only a
 * command run by this user (over the daemon's private socket) can get it a one-time code. There is
 * deliberately no field to paste the token: a fake page on another localhost port could look the
 * same and collect it.
 */
export function LockScreen() {
  const t = useT();
  const { phase, reason } = useAuth();
  const why = reason === "codeInvalid" ? "lock.codeInvalid" : reason === "unreachable" ? "lock.unreachable" : reason === "loggedOut" ? "lock.loggedOut" : reason ? "lock.expired" : null;
  return (
    <div className="lock-page">
      <header className="topbar">
        <div className="brand">
          <Logo />
          Hameau
        </div>
      </header>
      {phase === "opening" ? (
        <main className="lock" aria-busy="true">
          <p>{t("lock.opening")}</p>
        </main>
      ) : (
        <main className="lock">
          <h1>{t("lock.title")}</h1>
          {why && <p className="lock-why" role="status">{t(why)}</p>}
          <p>{t("lock.intro")}</p>
          <pre>hameau open</pre>
          <p className="setup-note">{t("lock.alternatives")}</p>
          <p className="lock-never">
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="M10 2.5 4 5v4.6c0 3.6 2.5 6.5 6 7.9 3.5-1.4 6-4.3 6-7.9V5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              <path d="m7.2 10 2 2 3.8-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t("lock.never")}</span>
          </p>
        </main>
      )}
    </div>
  );
}
