"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Mountain, ShieldCheck, Ticket, Trophy, User } from "../ui/icons";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import { navActive, navItems } from "./nav";

const ICONS: Record<string, typeof Mountain> = {
  "/markets": Mountain,
  "/bets": Ticket,
  "/leaderboard": Trophy,
  "/proof": ShieldCheck,
  "/profile": User,
};

/**
 * Floating tab bar for app screens below md (design.pen "Tab Bar" A2JnT, M3/M7/M8/M10): 62 px
 * glass capsule (card at 85 %, blur 20, hairline, tabbar shadow), 16 px from the screen edges;
 * the site nav (nav.ts: Markets · My bets · Leaderboard · Proof · Profile, user fix #4; Leaderboard and
 * Proof only once a real mainnet bet exists, user fix #7) as 21 px
 * lucide icons over Inter 10 labels. Active tab: ink at 7 % behind, ink 600;
 * others ink-3 500. The body gets bottom padding for it (globals.css, body:has([data-tabbar])).
 */
export function MobileTabBar() {
  const path = usePathname() ?? "/";
  const nav = navItems(useRealBetsExist());
  return (
    <nav
      data-tabbar=""
      aria-label="App"
      className="fixed inset-x-4 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex h-[62px] gap-0 rounded-[31px] border border-line p-1.5 shadow-tabbar backdrop-blur-[20px] md:hidden"
      style={{ background: "color-mix(in srgb, var(--c-card) 85%, transparent)" }}
    >
      {nav.map((item) => {
        const { href, label } = item;
        const Icon = ICONS[href] ?? Mountain;
        const active = navActive(path, item);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-1 flex-col items-center justify-center gap-[3px] rounded-[25px] transition-colors duration-150 ${
              active ? "bg-ink-a1 text-ink" : "text-ink-3 hover:text-ink-2"
            }`}
            style={active ? { background: "color-mix(in srgb, var(--c-ink) 7%, transparent)" } : undefined}
          >
            <Icon size={21} />
            <span className={`whitespace-nowrap text-[10px] leading-3 ${active ? "font-semibold" : "font-medium"}`}>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
