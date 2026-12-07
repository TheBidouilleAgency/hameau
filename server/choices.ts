// Detects the numbered options of a blocked agent's dialog on its visible screen, e.g.
//   Do you want to proceed?
//   ❯ 1. Yes
//     2. Yes, and don't ask again for this command
//     3. No, and tell Claude what to do differently (esc)

import type { ChoicesResponse } from "../shared/protocol.ts";

const OPTION_RE = /^\s*[│|]?\s*([❯›>▶]\s*)?(\d{1,2})[.)]\s+(.+?)\s*[│|]?\s*$/;

export function parseChoices(screen: string): ChoicesResponse {
  const lines = screen.split("\n").slice(-60);
  // Walk upward from the bottom to find the last block of options numbered 1..n.
  let block: { idx: number; key: string; label: string; cursor: boolean }[] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = OPTION_RE.exec(lines[i]!);
    if (m) {
      block.unshift({ idx: i, key: m[2]!, label: m[3]!.replace(/\s{2,}.*$/, ""), cursor: !!m[1] });
      if (m[2] === "1") break;
    } else if (block.length && !/^\s*$/.test(lines[i]!) && !/^\s{4,}\S/.test(lines[i]!)) {
      // A non-indented, non-option line inside the block: not a dialog, keep looking above.
      block = [];
    }
  }
  const ordered = block.length >= 2 && block[0]!.key === "1" && block.every((o, i) => Number(o.key) === i + 1);
  // A real selection dialog always shows a cursor on one option; a plain numbered list does not.
  if (!ordered || !block.some((o) => o.cursor)) return { question: null, options: [] };

  let question: string | null = null;
  for (let i = block[0]!.idx - 1; i >= Math.max(0, block[0]!.idx - 6); i--) {
    const t = lines[i]!.replace(/^[\s│|]+|[\s│|]+$/g, "");
    if (t && !/^[─━═\-]+$/.test(t)) {
      question = t;
      break;
    }
  }
  return { question, options: block.map(({ key, label }) => ({ key, label })) };
}
