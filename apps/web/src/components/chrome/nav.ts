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
  /** Only once a real mainnet bet exists (user fix #7): Leaderboard and Proof would be empty before. */
  readonly realOnly?: boolean;
}

export const NAV: readonly NavItem[] = [
  { href: "/markets", label: "Markets", also: ["/m/"] },
  { href: "/bets", label: "My bets", also: [], badge: true },
  { href: "/leaderboard", label: "Leaderboard", also: [], realOnly: true },
  { href: "/proof", label: "Proof", also: [], realOnly: true },
  { href: "/profile", label: "Profile", also: [] },
];

/**
 * The nav to show: everything once a real mainnet bet exists, else without the `realOnly` items
 * (Leaderboard, Proof). `realBets` comes from useRealBetsExist(); the routes stay reachable by URL.
 */
export function navItems(realBets: boolean): readonly NavItem[] {
  return realBets ? NAV : NAV.filter((n) => !n.realOnly);
}

/** True when `path` is the item's page, one of its sub-pages, or one of its `also` prefixes. */
export function navActive(path: string, item: Pick<NavItem, "href" | "also">): boolean {
  if (item.href.includes("#")) return false;
  return path === item.href || path.startsWith(`${item.href}/`) || item.also.some((p) => path.startsWith(p));
}
