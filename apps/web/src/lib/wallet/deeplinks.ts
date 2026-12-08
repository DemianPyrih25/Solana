/**
 * Mobile wallet deep links (PLAN §7.1, §5.2 F1). A phone browser has no wallet extension, so we
 * offer "Open in Solflare / Phantom": the wallet's in-app browser opens this same page, where the
 * wallet registers itself through wallet-standard.
 *   Solflare: https://solflare.com/ul/v1/browse/<url>?ref=<ref>
 *   Phantom:  https://phantom.com/ul/browse/<url>?ref=<ref>
 */

export type Platform = "ios" | "android" | "desktop";

export function detectPlatform(userAgent: string, maxTouchPoints = 0): Platform {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  // iPadOS 13+ reports a desktop Safari UA.
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return "desktop";
}

export const DEEP_LINK_WALLETS = [
  { id: "solflare", name: "Solflare" },
  { id: "phantom", name: "Phantom" },
] as const;

export type DeepLinkWallet = (typeof DEEP_LINK_WALLETS)[number]["id"];

/** Browse deep link that opens `pageUrl` inside the wallet's in-app browser. */
export function browseDeepLink(wallet: DeepLinkWallet, pageUrl: string, ref?: string): string {
  const url = encodeURIComponent(pageUrl);
  const r = encodeURIComponent(ref ?? new URL(pageUrl).origin);
  return wallet === "solflare" ? `https://solflare.com/ul/v1/browse/${url}?ref=${r}` : `https://phantom.com/ul/browse/${url}?ref=${r}`;
}
