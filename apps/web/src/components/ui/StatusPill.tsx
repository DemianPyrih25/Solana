import type { BetStatus } from "@/lib/api/types";
import { STATUS_COPY } from "@/lib/bet-status";
import { usdSigned } from "@/lib/format";
import { Check, Clock, Close, Info } from "./icons";

const TONE = {
  neutral: "bg-ink-a1 text-ink-2",
  up: "bg-up-soft text-up",
  down: "bg-down-soft text-down",
  warn: "bg-down-soft text-ink",
} as const;

export function StatusPill({ status, result }: { status: BetStatus; result?: number | null }) {
  const s = STATUS_COPY[status];
  const Icon = status === "WON" ? Check : s.tone === "down" ? Close : s.settled ? Info : Clock;
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-mono text-xs ${TONE[s.tone]}`}>
      <Icon size={12} />
      {s.label}
      {result != null && s.settled ? <span className="ml-1">{usdSigned(result)}</span> : null}
    </span>
  );
}
