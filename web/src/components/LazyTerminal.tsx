import { Suspense, lazy, type ComponentProps } from "react";

// xterm.js is a third of the page's code and only shows when a terminal is opened: load it then.
const AnsiTerminal = lazy(() => import("./AnsiTerminal.tsx").then((m) => ({ default: m.AnsiTerminal })));

/** The colored terminal mirror, loaded on first use (an empty frame meanwhile). */
export function LazyTerminal(props: ComponentProps<typeof AnsiTerminal>) {
  return (
    <Suspense fallback={<div className="term-frame" />}>
      <AnsiTerminal {...props} />
    </Suspense>
  );
}
