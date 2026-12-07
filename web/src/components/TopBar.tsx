import { useEffect, useState } from "react";
import type { Agent } from "../../../shared/protocol.ts";
import { appName, type NotifPermission } from "../desktopApp.ts";
import { STATUSES } from "../lib.ts";
import { StatusDot } from "./StatusDot.tsx";
import { useT } from "../i18n.ts";
import { Logo } from "./Logo.tsx";

interface Props {
  agents: Agent[];
  connected: boolean;
  /** e.g. "herdr 0.9.1", from state.host. */
  hostLabel?: string;
  /** null: not known yet (the desktop app has not answered), no button. */
  notifications: NotifPermission | null;
  /** In the desktop app: the help speaks of macOS's settings, not the browser's. */
  desktopApp: boolean;
  onNotifications: () => void;
  /** Opens System Settings at the app's notifications (desktop app). */
  onNotificationSettings: () => void;
}

export function TopBar({ agents, connected, hostLabel, notifications, desktopApp, onNotifications, onNotificationSettings }: Props) {
  const t = useT();
  const [help, setHelp] = useState(false);
  // asked: the help points at macOS's banner at once; allowed meanwhile: nothing more to say
  useEffect(() => {
    if (notifications === "pending") setHelp(true);
    else if (notifications !== "denied") setHelp(false);
  }, [notifications]);
  const app = appName();
  const settingsButton = desktopApp && (
    <button type="button" onClick={onNotificationSettings}>
      {t("top.notifOpenSettings")}
    </button>
  );
  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        Hameau
      </div>

      <div className="counts">
        {STATUSES.map(({ key, label }) => {
          const n = agents.filter((a) => a.status === key).length;
          if (!n && (key === "unknown" || key === "blocked")) return null;
          return (
            <span key={key} className="count">
              <StatusDot status={key} />
              {label}
              <b>{n}</b>
            </span>
          );
        })}
      </div>

      <div className="topbar-right">
        {notifications === "default" && (
          <button type="button" className="ghost" onClick={onNotifications} title={t("top.notifTitle")}>
            {t("top.notif")}
          </button>
        )}
        {notifications === "granted" && (
          <button type="button" className="ghost notif-state" data-state="on" onClick={onNotifications} title={t("top.notifOnTitle")}>
            {t("top.notifOn")}
          </button>
        )}
        {notifications === "pending" && (
          <span className="notif-wrap">
            <button type="button" className="ghost notif-state" data-state="pending" aria-expanded={help} onClick={() => setHelp((h) => !h)}>
              {t("top.notifPending")}
            </button>
            {help && (
              <span className="notif-help" role="status">
                <span>
                  <b>↗ </b>
                  {t("top.notifPendingHelp", { app })}
                </span>
                <span className="notif-help-small">{t("top.notifPendingGone")}</span>
                <span className="notif-help-actions">{settingsButton}</span>
              </span>
            )}
          </span>
        )}
        {notifications === "denied" && (
          <span className="notif-wrap">
            <button
              type="button"
              className="ghost notif-state"
              data-state="off"
              aria-expanded={help}
              onClick={() => setHelp((h) => !h)}
              title={t("top.notifOffTitle")}
            >
              {t("top.notifOff")}
            </button>
            {help && (
              <span className="notif-help" role="note">
                {desktopApp ? t("top.notifHelpApp", { app }) : t("top.notifHelpWeb")}
                <span className="notif-help-actions">
                  {settingsButton}
                  <button type="button" onClick={() => setHelp(false)}>
                    {t("top.notifHelpClose")}
                  </button>
                </span>
              </span>
            )}
          </span>
        )}
        <span className="conn" data-state={connected ? "on" : "off"}>
          <span className="sdot" />
          {connected ? hostLabel || t("top.connected") : t("top.disconnected")}
        </span>
      </div>
    </header>
  );
}
