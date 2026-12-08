/**
 * Display formatting. Floats are for display only (PLAN §4.1); never feed these strings back
 * into math or order building.
 */

const usd2 = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$21.79", "-$6.42". */
export function usd(value: number): string {
  return usd2.format(value);
}

/** "+$11.79" / "−$6.42" (true minus sign for typography). Anything that rounds to a cent of zero is "$0.00", never "−$0.00". */
export function usdSigned(value: number): string {
  const s = usd2.format(Math.abs(value));
  const cents = Math.round(Math.abs(value) * 100);
  if (cents === 0) return s;
  if (value > 0) return `+${s}`;
  if (value < 0) return `−${s}`;
  return s;
}

/** Whole dollars when the amount is whole: "$10", otherwise "$10.50". */
export function usdShort(value: number): string {
  return Number.isInteger(value) ? `$${value.toLocaleString("en-US")}` : usd(value);
}

/** Decimal places needed to show a price at the given tick size (SOL 0.01 → 2, BTC 1 → 0). */
export function decimalsForTick(tick: number): number {
  if (!(tick > 0)) return 2;
  const d = Math.max(0, Math.ceil(-Math.log10(tick) - 1e-9));
  return Math.min(d, 8);
}

/** A price at market precision: "$61.83", "$46,460", "$1,439.90". */
/** Decimals to display a price with: whole dollars or cents, so a 0.1 tick shows "1,439.90". */
export function displayDecimals(tick: number): number {
  const d = decimalsForTick(tick);
  return d === 1 ? 2 : d;
}

export function price(value: number, tick = 0.01): string {
  const d = displayDecimals(tick);
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

/**
 * A level as a person would say it: "$70", "$58.50", "$1,600", "$50k", "$47.5k".
 * Thousands abbreviate from $10,000 when the result stays exact to 0.1k.
 */
export function level(value: number): string {
  if (Math.abs(value) >= 10_000) {
    const k = value / 1000;
    if (Math.abs(k * 10 - Math.round(k * 10)) < 1e-6) {
      return `$${k.toLocaleString("en-US", { maximumFractionDigits: 1 })}k`;
    }
  }
  const whole = Math.abs(value - Math.round(value)) < 1e-9;
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : value < 1 ? 4 : 2,
  })}`;
}

/** Fraction → "33.6%". */
export function pct(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

/** Fraction → "+12.9%" / "−6.5%". */
export function pctSigned(fraction: number, digits = 1): string {
  const s = `${Math.abs(fraction * 100).toFixed(digits)}%`;
  if (fraction > 0) return `+${s}`;
  if (fraction < 0) return `−${s}`;
  return s;
}

/** Days → "~22 h", "~2.8 days", "~3 weeks". */
export function duration(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return "—";
  const hours = days * 24;
  if (hours < 1) return `~${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 36) return `~${Math.round(hours)} h`;
  if (days < 14) return `~${days < 3 ? days.toFixed(1) : Math.round(days)} days`;
  return `~${Math.round(days / 7)} weeks`;
}

/** Wallet address → "7xKp…3fA9". */
export function shortAddress(address: string, head = 4, tail = 4): string {
  if (address.length <= head + tail + 1) return address;
  return `${address.slice(0, head)}…${address.slice(-tail)}`;
}

/** ISO time → "12s ago", "3m ago", "2h ago", "Dec 5". */
export function ago(iso: string, now: number = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
