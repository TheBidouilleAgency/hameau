import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { readAgent } from "../lib.ts";
import { explainIfHostDown } from "../host.ts";
import { DARK_QUERY, MONO_FONT, followScheme, terminalThemeFor } from "../theme.ts";
import { useT } from "../i18n.ts";

const POLL_MS = 1500;
const MAX_FONT = 13;
const MIN_FONT = 8;
const LINE_HEIGHT = 1.12;
const HIDE_CURSOR = "\x1b[?25l";

/** Width of one monospace cell per pixel of font size. */
function measureCharRatio(): number {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return 0.6;
  ctx.font = `100px ${MONO_FONT}`;
  return ctx.measureText("MMMMMMMMMM").width / 1000;
}

interface Props {
  agentId: string;
  /** Keep the view pinned to the bottom when new output arrives. */
  follow: boolean;
}

/**
 * Read-only, colored mirror of an agent's terminal. Polls /api/read in ANSI format and
 * replays it into xterm.js at the terminal's real column count, scaling the font so
 * the full width fits (horizontal scroll below MIN_FONT).
 */
export function AnsiTerminal({ agentId, follow }: Props) {
  const t = useT();
  const frameRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(follow);
  const [error, setError] = useState<string | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);

  followRef.current = follow;

  useEffect(() => {
    const frame = frameRef.current;
    const host = hostRef.current;
    if (!frame || !host) return;

    const term = new Terminal({
      theme: terminalThemeFor(matchMedia(DARK_QUERY).matches),
      fontFamily: MONO_FONT,
      fontSize: 12,
      lineHeight: LINE_HEIGHT,
      disableStdin: true,
      cursorBlink: false,
      cursorInactiveStyle: "none",
      scrollback: 10_000,
      cols: 120,
      rows: 30,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    term.write(HIDE_CURSOR);
    // Light or dark with the system, live: setting options.theme repaints without touching the buffer.
    const stopScheme = followScheme(matchMedia(DARK_QUERY), (dark) => {
      term.options.theme = terminalThemeFor(dark);
    });

    const ratio = measureCharRatio();
    let paneCols: number | null = null;
    let lastText = "";
    let first = true;
    let disposed = false;

    /** Size the terminal: pane's columns, font scaled to fit, rows from height. */
    const layout = () => {
      const style = getComputedStyle(frame);
      const innerW = frame.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 12; // scrollbar
      const cols = paneCols ?? fit.proposeDimensions()?.cols ?? 120;
      const fontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Math.floor((innerW / (cols * ratio)) * 2) / 2));
      if (term.options.fontSize !== fontSize) term.options.fontSize = fontSize;
      const rows = fit.proposeDimensions()?.rows ?? 30;
      if (cols !== term.cols || rows !== term.rows) term.resize(cols, Math.max(rows, 5));
    };

    const ro = new ResizeObserver(() => layout());
    ro.observe(frame);

    const onScroll = term.onScroll(() => {
      const b = term.buffer.active;
      setScrolledUp(b.viewportY < b.baseY);
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const r = await readAgent(agentId, "ansi");
        if (disposed) return;
        setError(null);
        if (r.cols && r.cols !== paneCols) {
          paneCols = r.cols;
          layout();
        }
        if (r.text !== lastText) {
          lastText = r.text;
          const b = term.buffer.active;
          const atBottom = b.viewportY >= b.baseY;
          const keepY = b.viewportY;
          term.reset();
          term.write(HIDE_CURSOR + r.text.replace(/\s+$/, ""), () => {
            if (first || (followRef.current && atBottom)) term.scrollToBottom();
            else term.scrollToLine(keepY);
            first = false;
          });
        }
      } catch (e) {
        if (!disposed) setError((e as Error).message);
      } finally {
        if (!disposed) timer = setTimeout(tick, POLL_MS);
      }
    };
    layout();
    void tick();

    return () => {
      disposed = true;
      stopScheme();
      clearTimeout(timer);
      ro.disconnect();
      onScroll.dispose();
      term.dispose();
    };
  }, [agentId]);

  return (
    <div className="term-frame" ref={frameRef}>
      <div className="term-host" ref={hostRef} />
      {error ? (
        <span className="term-status">{t("term.readError", { error: explainIfHostDown(error) })}</span>
      ) : scrolledUp ? (
        <span className="term-status">{t("term.frozen")}</span>
      ) : null}
    </div>
  );
}
