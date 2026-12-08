import { usd } from "@/lib/format";

/**
 * "If wrong" as the mockup writes it: what a wrong call costs, net of what the engine says comes
 * back (`getBackIfStop`), with a true minus — "−$10.00" (cents) or "−$10" (short, market cards).
 */
export function lossText(stake: number, backIfStop: number, cents = true): string {
  const loss = Math.max(0, Math.round((stake - backIfStop) * 100) / 100);
  if (!cents && Number.isInteger(loss)) return `−$${loss.toLocaleString("en-US")}`;
  return `−${usd(loss)}`;
}
