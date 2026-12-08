import type { BetView, Candle } from "@/lib/api/types";
import { isSettled } from "@/lib/bet-status";
import { level, pct, price, usd, usdSigned } from "@/lib/format";
import { chanceAt, floorOf, liveChanceOf, settledKind, targetOf, worthAt } from "./bet-math";

export type ActivityKind = "trade" | "price" | "alert" | "settle";
export interface ActivityEvent {
  readonly key: string;
  /** Epoch ms; null for "next". */
  readonly at: number | null;
  readonly kind: ActivityKind;
  /** Dot: solid ink, solid sage/clay, ring (ink), or a faint ring (next). */
  readonly dot: "ink" | "up" | "down" | "ring" | "next";
  readonly title: string;
  readonly desc: string;
  readonly links?: readonly { label: string; href: string }[];
}

const solscan = (sig: string) => `https://solscan.io/tx/${encodeURIComponent(sig)}`;
/** "−$11.16" that never breaks between the sign and the amount (word joiner after the sign). */
const MINUS = String.fromCharCode(0x2212);
const JOIN = String.fromCharCode(0x2060);
const signed = (n: number) => {
  const s = usdSigned(n);
  return s.startsWith(MINUS) || s.startsWith("+") ? `${s[0]}${JOIN}${s.slice(1)}` : s;
};
const short = (s: string) => (s.length > 10 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s);

/**
 * The 09 Activity timeline, derived from the bet and the hourly Phoenix candles since it opened:
 * opened, chance crossing 50 %, the best and worst hour, the latest price, then how it settles.
 */
export function activityOf(bet: BetView, candles: readonly Candle[], tick: number, now: number): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  const t = targetOf(bet);
  const f = floorOf(bet);
  const opened = Date.parse(bet.openedAt);
  const ended = bet.settledAt ? Date.parse(bet.settledAt) : now;
  const up = t > f;
  const links: { label: string; href: string }[] = [];
  if (bet.openSig) links.push({ label: `Open tx ${short(bet.openSig)}`, href: bet.openUrl ?? solscan(bet.openSig) });

  out.push({
    key: "opened",
    at: opened,
    kind: "trade",
    dot: "ink",
    title: "Opened",
    desc:
      `Opened with a ${usd(bet.stake).replace(/\.00$/, "")} stake` +
      (bet.entryPrice != null ? ` at ${price(bet.entryPrice, tick)}` : "") +
      `. Chance ${pct(bet.chanceAtEntry)}, so ${usd(bet.getBackIfTarget)} back if right and ${usd(bet.getBackIfStop)} if wrong.`,
    links,
  });

  const since = candles.filter((c) => c.time * 1000 >= opened - 3_600_000 && c.time * 1000 <= ended);
  if (since.length) {
    const mid = (t + f) / 2;
    const entrySide = bet.entryPrice != null ? (up ? bet.entryPrice >= mid : bet.entryPrice <= mid) : false;
    if (!entrySide) {
      const cross = since.find((c) => c.time * 1000 > opened && (up ? c.close >= mid : c.close <= mid));
      if (cross)
        out.push({
          key: "mid",
          at: cross.time * 1000 + 3_600_000,
          kind: "price",
          dot: "up",
          title: "Chance crossed 50%",
          desc: `${bet.symbol} closed the hour at ${price(cross.close, tick)}, past ${price(mid, tick)}, the midpoint of your levels. Worth about ${usd(worthAt(bet, cross.close))} then.`,
        });
    }
    const after = since.filter((c) => c.time * 1000 > opened);
    if (after.length) {
      const best = after.reduce((m, c) => (up ? (c.high > m.high ? c : m) : c.low < m.low ? c : m), after[0]!);
      const bp = up ? best.high : best.low;
      const short2 = Math.abs(t - bp);
      out.push({
        key: "best",
        at: best.time * 1000,
        kind: "price",
        dot: "up",
        title: `${up ? "High" : "Low"} of ${price(bp, tick)}`,
        desc: `${price(short2, tick)} short of target. Chance peaked at ${pct(chanceAt(bet, bp))}, worth about ${usd(worthAt(bet, bp))}.`,
      });
      const worst = after.reduce((m, c) => (up ? (c.low < m.low ? c : m) : c.high > m.high ? c : m), after[0]!);
      const wp = up ? worst.low : worst.high;
      if (bet.entryPrice != null && (up ? wp < bet.entryPrice : wp > bet.entryPrice)) {
        out.push({
          key: "worst",
          at: worst.time * 1000,
          kind: "price",
          dot: "down",
          title: `${up ? "Low" : "High"} of ${price(wp, tick)}`,
          desc: `${price(Math.abs(wp - f), tick)} from the floor. Chance dipped to ${pct(chanceAt(bet, wp))}, worth about ${usd(worthAt(bet, wp))}.`,
        });
      }
    }
  }

  if (!isSettled(bet.status)) {
    const c = liveChanceOf(bet);
    if (bet.mark != null)
      out.push({
        key: "now",
        at: now,
        kind: "price",
        dot: "ring",
        title: `Price update · ${price(bet.mark, tick)}`,
        desc: `Chance ${c !== null ? pct(c) : "—"} now.${bet.cashOutValue != null ? ` Cash-out value ${usd(bet.cashOutValue)} (${signed(bet.cashOutValue - bet.stake)}).` : ""}`,
      });
    out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    out.push({
      key: "next",
      at: null,
      kind: "settle",
      dot: "next",
      title: "Settles on its own",
      desc: `At ${level(t)} you get ${usd(bet.getBackIfTarget)} back (${signed(bet.getBackIfTarget - bet.stake)}). At ${level(f)} you get ${usd(bet.getBackIfStop)} back (${signed(bet.getBackIfStop - bet.stake)}).`,
    });
    return out;
  }

  const k = settledKind(bet);
  const closeLinks = bet.closeSig ? [{ label: `Close tx ${short(bet.closeSig)}`, href: bet.closeUrl ?? solscan(bet.closeSig) }] : [];
  out.push({
    key: "settled",
    at: ended,
    kind: "trade",
    dot: k === "won" ? "up" : k === "lost" ? "down" : "ink",
    title: k === "won" ? `Touched ${level(t)} · won` : k === "lost" ? `Touched ${level(f)}` : k === "cashed" ? "Cashed out" : "Not placed",
    desc: bet.statusLine ?? (bet.returned != null ? `${usd(bet.returned)} back (${signed(bet.returned - bet.stake)}).` : ""),
    links: closeLinks,
  });
  return out.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}
