import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** What to show instead of the broken part (nothing by default). */
  fallback?: (error: Error) => ReactNode;
  /** Told once when the part breaks, e.g. to close a panel and show a toast. */
  onError?: (error: Error) => void;
}

/**
 * Keeps an error in one part of the page (the 3D view, a panel) from blanking the whole page, as
 * React unmounts everything above an uncaught render error. Give it a `key` to reset it.
 */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    this.props.onError?.(error instanceof Error ? error : new Error(String(error)));
  }

  render() {
    if (this.state.error) return this.props.fallback?.(this.state.error) ?? null;
    return this.props.children;
  }
}
