// The terminal's colours, built from the interface's tokens (styles.css, HAM-22): its background is
// the card paper (--surface) of the current theme, its text the ink (--encre), and the 16 ANSI colours
// are tuned so each one stays readable on that background (measured in theme.test.ts: at least 4.5:1,
// 3:1 for black and bright black on the dark background, where they are meant to be dim).

import type { ITheme } from "@xterm/xterm";

/** The 16 ANSI colours, in xterm's order. */
export const ANSI_KEYS = [
  "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
  "brightBlack", "brightRed", "brightGreen", "brightYellow", "brightBlue", "brightMagenta", "brightCyan", "brightWhite",
] as const;
export type AnsiKey = (typeof ANSI_KEYS)[number];
type Palette = Required<Pick<ITheme, AnsiKey | "background" | "foreground" | "cursor" | "cursorAccent" | "selectionBackground">>;

/**
 * Light theme: --surface #fffcf5 and --encre #073642. On a light paper the "bright" variants are the
 * deeper ones (a pale bright colour would vanish), and white is a grey that still reads.
 */
export const terminalThemeLight: Palette = {
  background: "#fffcf5",
  foreground: "#073642",
  cursor: "#b8441a",
  cursorAccent: "#fffcf5",
  selectionBackground: "rgba(242, 193, 78, 0.35)",
  black: "#073642",
  red: "#b03a1e",
  green: "#4c7a2f",
  yellow: "#8a6100",
  blue: "#1f5f99",
  magenta: "#a3346d",
  cyan: "#1d6b66",
  white: "#5e6e70",
  brightBlack: "#2c4a52",
  brightRed: "#8c2f12",
  brightGreen: "#3a6023",
  brightYellow: "#6b4c00",
  brightBlue: "#1a4c80",
  brightMagenta: "#7d2f8c",
  brightCyan: "#145853",
  brightWhite: "#4f6a71",
};

/** Dark theme: --surface #0f2c34 and --encre #f3ecd9; the dark theme's own link, ok and gold tones. */
export const terminalThemeDark: Palette = {
  background: "#0f2c34",
  foreground: "#f3ecd9",
  cursor: "#f2c14e",
  cursorAccent: "#0f2c34",
  selectionBackground: "rgba(242, 193, 78, 0.28)",
  black: "#5f7d85",
  red: "#f07a5f",
  green: "#8fc06a",
  yellow: "#f2c14e",
  blue: "#7fb2e5",
  magenta: "#e08cc0",
  cyan: "#6fc9bf",
  white: "#c9c2ae",
  brightBlack: "#6f8a8f",
  brightRed: "#ff9d84",
  brightGreen: "#b0d98f",
  brightYellow: "#ffd77a",
  brightBlue: "#a6cbf2",
  brightMagenta: "#f0b0d8",
  brightCyan: "#9de0d6",
  brightWhite: "#fdf6e3",
};

export const terminalThemeFor = (dark: boolean): Palette => (dark ? terminalThemeDark : terminalThemeLight);

export const DARK_QUERY = "(prefers-color-scheme: dark)";

/**
 * Calls `apply` with the current scheme now and on every change of the system theme; returns the
 * function that stops listening. The terminal sets `options.theme` from it: xterm repaints in place
 * and keeps its buffer (scrollback included).
 */
export function followScheme(mql: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">, apply: (dark: boolean) => void): () => void {
  apply(mql.matches);
  const onChange = (e: MediaQueryListEvent | { matches: boolean }) => apply(e.matches);
  mql.addEventListener("change", onChange as (e: MediaQueryListEvent) => void);
  return () => mql.removeEventListener("change", onChange as (e: MediaQueryListEvent) => void);
}

export const MONO_FONT = '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, monospace';
