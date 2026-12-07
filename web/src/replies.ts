// Suggested replies for an agent's last message, e.g. the orchestrator's usual
//
//   Comment je fais pour le merge ?
//   1. **Je l'interromps tout de suite** (touche Échap), puis …
//   2. **Je lui envoie ce message sans l'interrompre.** …
//   3. **Je laisse le merge se faire**, si …
//
// -> buttons "1 Je l'interromps tout de suite", … that send "1", "2", "3".

export interface ReplyOption {
  label: string;
  /** Text sent to the agent. */
  value: string;
  /** Short number/letter shown in the button, if any. */
  key?: string;
  tone?: "approve" | "hold";
}

import { t } from "./i18n.ts";

const ITEM_RE = /^\s{0,3}(\d{1,2})[.)]\s+(.+)$/;

function labelOf(body: string): string {
  const bold = /\*\*(.+?)\*\*/.exec(body)?.[1];
  const raw = (bold ?? body).replace(/[*_`]/g, "").replace(/[.:,;]\s*$/, "").trim();
  return raw.length > 70 ? `${raw.slice(0, 69)}…` : raw;
}

/** Numbered options forming the last block of the message, if the message asks something. */
function trailingOptions(text: string): ReplyOption[] {
  const lines = text.trimEnd().split("\n");
  const items: { n: number; body: string }[] = [];
  let i = lines.length - 1;
  for (; i >= 0; i--) {
    const line = lines[i]!;
    const m = ITEM_RE.exec(line);
    if (m) items.unshift({ n: Number(m[1]), body: m[2]! });
    else if (line.trim() && !/^\s{2,}\S/.test(line)) break; // left the list
  }
  if (items.length < 2 || !items.every((it, k) => it.n === k + 1)) return [];
  // The list must answer a question asked just before it.
  const before = lines.slice(Math.max(0, i - 3), i + 1).join("\n");
  if (!before.includes("?")) return [];
  return items.map((it) => ({ key: String(it.n), value: String(it.n), label: labelOf(it.body) }));
}

const MERGE_RE = /\b(merg|auto-merge|livr|feu vert|ship|green light)/i;

export function suggestReplies(text: string): ReplyOption[] {
  const options = trailingOptions(text);
  if (options.length) return options;

  // No explicit options: a closing question about merging/delivering gets approve/hold.
  const paragraphs = text.trim().split(/\n\s*\n/);
  const asks = paragraphs.slice(-2).find((p) => p.includes("?"));
  if (asks && MERGE_RE.test(asks)) {
    return [
      { label: t("reply.mergeOk"), value: t("reply.mergeOkValue"), tone: "approve" },
      { label: t("reply.mergeHold"), value: t("reply.mergeHoldValue"), tone: "hold" },
    ];
  }
  return [];
}
