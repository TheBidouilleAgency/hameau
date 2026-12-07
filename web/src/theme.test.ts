import { test } from "node:test";
import assert from "node:assert/strict";
import { ANSI_KEYS, followScheme, terminalThemeDark, terminalThemeFor, terminalThemeLight } from "./theme.ts";

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test("every ANSI colour reads on the light terminal: 4.5:1 at least", () => {
  for (const k of ANSI_KEYS) {
    const r = contrast(terminalThemeLight[k], terminalThemeLight.background);
    assert.ok(r >= 4.5, `${k} ${terminalThemeLight[k]}: ${r.toFixed(2)}`);
  }
  assert.ok(contrast(terminalThemeLight.foreground, terminalThemeLight.background) >= 4.5);
});

test("every ANSI colour reads on the dark terminal: 4.5:1, 3:1 for the dim blacks", () => {
  for (const k of ANSI_KEYS) {
    const min = k === "black" || k === "brightBlack" ? 3 : 4.5;
    const r = contrast(terminalThemeDark[k], terminalThemeDark.background);
    assert.ok(r >= min, `${k} ${terminalThemeDark[k]}: ${r.toFixed(2)}`);
  }
  assert.ok(contrast(terminalThemeDark.foreground, terminalThemeDark.background) >= 4.5);
});

test("the terminal follows the system theme, now and on change, until stopped", () => {
  const listeners = new Set<(e: { matches: boolean }) => void>();
  const mql = {
    matches: false,
    addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.add(l),
    removeEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.delete(l),
  };
  const seen: string[] = [];
  const stop = followScheme(mql as unknown as MediaQueryList, (dark) => seen.push(terminalThemeFor(dark).background));
  listeners.forEach((l) => l({ matches: true }));
  listeners.forEach((l) => l({ matches: false }));
  stop();
  listeners.forEach((l) => l({ matches: true }));
  assert.deepEqual(seen, ["#fffcf5", "#0f2c34", "#fffcf5"]);
  assert.equal(listeners.size, 0);
});
