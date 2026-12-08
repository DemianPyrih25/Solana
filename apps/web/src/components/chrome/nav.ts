/**
 * The one site nav (user fix #4): Markets · My bets · Leaderboard · Proof · Profile, the same on
 * every page — the marketing header, the app header and the phone tab bar all read this list.
 * My bets and Profile work without a session too: they show "Connect wallet" / "Try demo".
 */
export interface NavItem {
  readonly href: string;
  readonly label: string;
  /** Other path prefixes that light this item up (a market page belongs to Markets). */
  readonly also: readonly string[];
  /** Shows the open-bet count. */
  readonly badge?: boolean;
}

export const NAV: readonly NavItem[] = [
  { href: "/markets", label: "Markets", also: ["/m/"] },
  { href: "/bets", label: "My bets", also: [], badge: true },
  { href: "/leaderboard", label: "Leaderboard", also: [] },
  { href: "/proof", label: "Proof", also: [] },
  { href: "/profile", label: "Profile", also: [] },
];

/** True when `path` is the item's page, one of its sub-pages, or one of its `also` prefixes. */
export function navActive(path: string, item: Pick<NavItem, "href" | "also">): boolean {
  if (item.href.includes("#")) return false;
  return path === item.href || path.startsWith(`${item.href}/`) || item.also.some((p) => path.startsWith(p));
}
