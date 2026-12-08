import s from "./landing.module.css";

/**
 * Live-data state of the home page (see Landing): "live" while /api/markets answers, "loading"
 * before the first answer, "stale" while the last answer is kept on screen but no fresh one has
 * arrived for 15 s (a few dropped polls never flip it), "offline" when it failed before anything arrived.
 */
export type Feed = "loading" | "live" | "stale" | "offline";

/** True when live numbers are on screen (fresh or kept from the last answer). */
export const hasNumbers = (feed: Feed) => feed === "live" || feed === "stale";

/** The breathing dot of a "● Live" label: sage while live, clay while Phoenix is retried, still grey while loading. */
export function FeedDot({ feed, className = "size-1.5", night = false }: { feed: Feed; className?: string; night?: boolean }) {
  const tone = feed === "live" ? (night ? "bg-up-night" : "bg-up") : feed === "loading" ? (night ? "bg-on-night-2" : "bg-ink-3") : night ? "bg-down-night" : "bg-down";
  return <span aria-hidden="true" className={`shrink-0 rounded-full ${tone} ${feed === "live" ? s.breatheSoft : ""} ${className}`} />;
}

/** Short label for the state when it is not live. */
export function feedNote(feed: Feed): string {
  return feed === "stale" ? "last price · retrying" : feed === "offline" ? "Phoenix isn’t answering · retrying" : "connecting…";
}
