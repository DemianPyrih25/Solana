/**
 * Analytics events (PLAN §12): our own `events` table, no third party. Names are allow-listed;
 * props are small flat JSON. Server-side lifecycle events (bet_build, bet_confirmed, …) are
 * recorded by the routes themselves; the client posts UI events through POST /api/events.
 */
import { z } from "zod";
import type { ServerDeps } from "./deps";

export const EVENT_NAMES = [
  "visit",
  "geo_result",
  "sim_quote",
  "sim_bet",
  "connect",
  "attest_signed",
  "onboard_start",
  "onboard_done",
  "funding_needed",
  "swap_link_clicked",
  "quote",
  "bet_build",
  "bet_signed",
  "bet_confirmed",
  "bet_failed",
  "cashout",
  "settled",
  "withdraw",
  "share_created",
  "share_opened",
  "share_taken",
  "support_clicked",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

const propValue = z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]);

export const eventSchema = z
  .object({
    name: z.enum(EVENT_NAMES),
    session: z.string().trim().min(1).max(64).optional(),
    wallet: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/).optional(),
    props: z.record(z.string().max(40), propValue).optional(),
    at: z.string().datetime().optional(),
  })
  .strict()
  .refine((e) => !e.props || Object.keys(e.props).length <= 20, { message: "at most 20 props", path: ["props"] });

export const eventsBodySchema = z.union([eventSchema, z.object({ events: z.array(eventSchema).min(1).max(25) }).strict()]);

/** Server-side event; never throws (analytics must not break a bet). */
export async function track(
  d: Pick<ServerDeps, "store" | "now">,
  name: EventName,
  e: { wallet?: string | null; session?: string | null; props?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    await d.store.insertAnalytics([{ name, wallet: e.wallet ?? null, session: e.session ?? null, props: e.props ?? null, at: new Date(d.now()) }]);
  } catch (err) {
    console.warn("[before] analytics insert failed", (err as Error).message);
  }
}
