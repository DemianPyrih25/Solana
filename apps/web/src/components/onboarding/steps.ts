/** /start?step=connect|profile|fund|ready (or 1–4) → 0–3. Shared by the server page and the client screen. */
export function stepFromParam(raw: string | undefined): number {
  if (!raw) return 0;
  const named = ["connect", "profile", "fund", "ready"].indexOf(
    raw.toLowerCase(),
  );
  if (named >= 0) return named;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? Math.min(3, Math.max(0, n - 1)) : 0;
}
