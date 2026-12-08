/**
 * Public-feed privacy (PLAN §11.2): truncated wallets and bucketed stakes.
 */

/** First 4 + last 4 characters: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" → "7xKX…gAsU". */
export function truncateWallet(wallet: string, head = 4, tail = 4): string {
  if (wallet.length <= head + tail + 1) return wallet;
  return `${wallet.slice(0, head)}…${wallet.slice(-tail)}`;
}

/** Bucket edges in USD. A stake is shown as the bucket it falls in, never the exact amount. */
export const STAKE_BUCKETS: readonly { min: number; max: number | null; label: string }[] = [
  { min: 0, max: 5, label: "under $5" },
  { min: 5, max: 10, label: "$5–10" },
  { min: 10, max: 25, label: "$10–25" },
  { min: 25, max: 50, label: "$25–50" },
  { min: 50, max: 100, label: "$50–100" },
  { min: 100, max: null, label: "$100+" },
];

/** Lower edge inclusive, upper edge exclusive, except that the $100 MVP cap stays in "$50–100". */
export function bucketStake(usd: number): string {
  if (!Number.isFinite(usd) || usd < 0) return "—";
  if (usd === 100) return "$50–100";
  for (const b of STAKE_BUCKETS) if (usd >= b.min && (b.max === null || usd < b.max)) return b.label;
  return "$100+";
}
