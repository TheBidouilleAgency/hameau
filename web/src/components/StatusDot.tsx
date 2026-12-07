import type { AgentStatus } from "../../../shared/protocol.ts";

export function StatusDot({ status }: { status?: AgentStatus | null }) {
  return <span className="sdot" data-status={status ?? "idle"} aria-hidden="true" />;
}
