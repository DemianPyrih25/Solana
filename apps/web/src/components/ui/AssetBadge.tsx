/** Round ink badge with the asset's initial, as in the design's market rows. */
export function AssetBadge({ symbol, size = 22 }: { symbol: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink font-display text-on-ink"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.58) }}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}
