import type { AgentStatus } from "../../../shared/protocol.ts";

// Avatar backgrounds: each keeps at least 4.7:1 with the crème initials (HAM-22, measured).
const TONES = ["#b8441a", "#8a6100", "#9a3f12", "#4c7a2f", "#1d6b66", "#2a6496", "#5b5fa8", "#a3346d"];

function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h);
}

function initials(name: string): string {
  const ticket = /\b([A-Z]{2,})-(\d+)/.exec(name);
  if (ticket) return ticket[2]!.slice(-3);
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

interface Props {
  name: string;
  status?: AgentStatus;
  pinned?: boolean;
  size?: number;
}

export function Avatar({ name, status, pinned, size = 40 }: Props) {
  return (
    <span className="avatar" style={{ width: size, height: size }} data-pinned={pinned || undefined}>
      <span className="avatar-face" style={{ background: pinned ? undefined : TONES[hash(name) % TONES.length] }}>
        {pinned ? (
          <svg viewBox="0 0 24 24" width={size * 0.5} height={size * 0.5} aria-hidden="true">
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M15.5 8.5 13.2 13.2 8.5 15.5 10.8 10.8z" fill="currentColor" />
          </svg>
        ) : (
          initials(name)
        )}
      </span>
      {status && <span className="avatar-status sdot" data-status={status} />}
    </span>
  );
}
