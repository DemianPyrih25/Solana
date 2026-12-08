import { usdShort } from "@/lib/format";
import type { Direction } from "@/lib/levels";

/**
 * Ticket line "Worst case (price gaps past floor): −$10" (item 13). The stop usually fills near the
 * floor (the engine's "if wrong" amount), but a price jump past it can cost the whole stake: the
 * stake is the isolated margin, so it is also the cap. Never more.
 */
export function worstCaseLine(direction: Direction, stake: number): { label: string; sub: string; heading: string; value: string; text: string } {
  const other = direction === "up" ? "floor" : "ceiling";
  const value = `−${usdShort(stake)}`;
  const heading = `Worst case (price gaps past ${other})`;
  return { label: "Worst case", sub: `price gaps past ${other}`, heading, value, text: `${heading}: ${value}` };
}
