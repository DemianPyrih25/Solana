/**
 * Support channel (PLAN §5.4, Q-T3). NEXT_PUBLIC_SUPPORT_URL (a Telegram or Discord invite) is
 * inlined at build time; until the operator sets it, support links point to the FAQ's support
 * section, which says how to reach the team.
 */
export const SUPPORT_URL: string | null = normalizeSupportUrl(process.env.NEXT_PUBLIC_SUPPORT_URL);

/** Only absolute https links (or mailto:) are used; anything else falls back to the FAQ. */
export function normalizeSupportUrl(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^mailto:[^\s@]+@[^\s@]+$/i.test(v)) return v;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export const SUPPORT_FALLBACK_HREF = "/faq#support";

/** Fire-and-forget analytics event (PLAN §12); never blocks or throws. */
export function sendEvent(name: string, props?: Record<string, string | number | boolean | null>): void {
  try {
    const body = JSON.stringify({ name, ...(props ? { props } : {}) });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon("/api/events", new Blob([body], { type: "application/json" }));
      return;
    }
    void fetch("/api/events", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => undefined);
  } catch {
    /* analytics must never break the page */
  }
}
