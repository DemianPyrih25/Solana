"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import { isSettled } from "@/lib/bet-status";
import { useRealBetsExist } from "@/lib/hooks/use-real-bets-exist";
import { useResource } from "@/lib/hooks/use-resource";
import { useSession } from "@/lib/session/SessionProvider";
import { Logo } from "../ui/Logo";
import { ArrowRight, Bell, Search } from "../ui/icons";
import { MobileTabBar } from "./MobileTabBar";
import { navActive, navItems } from "./nav";
import { SessionControl } from "./SessionControl";
import { ThemeToggle } from "./ThemeToggle";

/*
 * One nav on every page (user fix #4): Markets · My bets · Leaderboard · Proof · Profile (nav.ts;
 * Leaderboard and Proof only once a real mainnet bet exists, user fix #7: navItems + useRealBetsExist),
 * plus the theme toggle and the session slot (SessionControl: "Connect wallet", the wallet pill or
 * the demo pill). Browsing never needs a wallet; it is asked for only on "Bet".
 *
 * The site header, per design.pen (daily-use pass, 2026-12-07):
 *  - "marketing" (01 Home "Nav" hopxH): transparent over the page, 26 × 56 padding (97 px tall),
 *    logo · "Markets · How it works · How odds work · Leaderboard" (Inter 14 ink-2, 34 px apart,
 *    spread with space-between) · "Sign in" + "Get started" (kSiwr, 45 px). Glass bar once scrolled.
 *  - "app" (App Shell / Top Bar nmG1W — every app screen 04–14 and the 17 Why modal's backdrop):
 *    64 px canvas bar, hairline below, 32 px padding; logo (app tone) + "Markets · My bets (count) ·
 *    Leaderboard" (Inter 14, active 500 ink, others 400 ink-2, 30 px apart, 48 px after the logo)
 *    left; search (300 × 38, "Search markets", ⌘K), alerts and the wallet pill right, 10 px apart.
 *  - "app-pills" is kept as an alias of "app": the separate pill bar (UFWvJ) was retired when
 *    08–11 moved onto the unified shell.
 * Below md the app header hides and the floating MobileTabBar (A2JnT) takes over; the marketing
 * header keeps the logo and a menu.
 *
 * The theme toggle is not in the mockup but must stay (circular wave): it sits as a quiet icon
 * button before the account controls.
 */

export type HeaderVariant = "marketing" | "app" | "app-pills";

/** Every nav destination (nav.ts) is an app screen, so the phone tab bar stays put across all five tabs. */
const APP_PREFIXES = ["/markets", "/m/", "/bets", "/leaderboard", "/proof", "/profile"];

function variantFor(path: string): HeaderVariant {
  const has = (list: string[]) => list.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`) || path === p.replace(/\/$/, ""));
  if (has(APP_PREFIXES)) return "app";
  return "marketing";
}

function subscribeScroll(cb: () => void) {
  window.addEventListener("scroll", cb, { passive: true });
  return () => window.removeEventListener("scroll", cb);
}
function useScrolled(): boolean {
  return useSyncExternalStore(subscribeScroll, () => window.scrollY > 8, () => false);
}

/** Open (unsettled) bets of the session, for the "My bets" badge and the alerts dot: the wallet's, or the demo's. */
function useOpenBetCount(): number {
  const session = useSession();
  const address = session.kind === "wallet" ? session.address : null;
  const res = useResource(address ? `open-bets:${address}` : null, (signal) => api.myBets(address, { signal }), { refreshMs: 30_000 });
  if (session.kind === "demo") return session.demo?.bets.filter((b) => b.status === "OPEN").length ?? 0;
  return res.data?.bets.filter((b) => !isSettled(b.status)).length ?? 0;
}

export function Header({
  variant,
  overlay = false,
  tabBar = true,
  openBets,
}: {
  variant?: HeaderVariant;
  overlay?: boolean;
  /** Phone tab bar (M4 Market & Bet has its own action bar instead). */
  tabBar?: boolean;
  /** Open-bet count from a screen that already holds the bets (e.g. the My bets example preview); else the wallet's own. */
  openBets?: number;
}) {
  const path = usePathname() ?? "/";
  const v = variant ?? variantFor(path);
  if (v === "marketing") return <MarketingHeader overlay={overlay} />;
  return (
    <>
      <AppHeader {...(openBets !== undefined ? { openBets } : {})} />
      {tabBar ? <MobileTabBar /> : null}
    </>
  );
}

/* ------------------------------------------------------------------------------------------ */

function MarketingHeader({ overlay }: { overlay: boolean }) {
  const path = usePathname() ?? "/";
  const scrolled = useScrolled();
  const session = useSession();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const solid = scrolled || open;
  const realBets = useRealBetsExist();
  const nav = navItems(realBets);

  return (
    <header
      className={`sticky top-0 z-40 transition-[background-color,border-color,backdrop-filter] duration-300 ${
        solid ? "border-b border-line bg-glass backdrop-blur-xl" : "border-b border-transparent"
      } ${overlay ? "-mb-[76px] md:-mb-[97px]" : ""}`}
    >
      <div className={`page flex items-center justify-between transition-[padding] duration-300 ${solid ? "py-3.5 md:py-[14px]" : "py-[18px] md:py-[26px]"}`}>
        <Logo />
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-[28px] xl:gap-[34px]">
            {nav.map((it) => {
              const active = navActive(path, it);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    className={`text-[14px] leading-[17px] transition-colors duration-150 hover:text-ink ${active ? "text-ink" : "text-ink-2"}`}
                  >
                    {it.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <div className="relative flex items-center gap-3 lg:gap-5">
          {/* Out of flow, so the nav keeps the mockup's space-between position. */}
          <ThemeToggle className="!absolute right-full mr-3 max-lg:!hidden" />
          {session.ready && session.kind === "none" ? (
            <>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => void session.connectWallet()}
                className="hidden rounded-sm text-[14px] leading-[17px] text-ink hover:underline hover:underline-offset-4 lg:inline-flex"
              >
                Connect wallet
              </button>
              <Link href="/markets" className="btn btn-primary hidden lg:inline-flex">
                Get started
              </Link>
            </>
          ) : (
            <SessionControl className="max-lg:!hidden" />
          )}
          <MenuButton open={open} onToggle={() => setOpen((o) => !o)} />
        </div>
      </div>
      {open ? <MobileSheet onClose={close} /> : null}
    </header>
  );
}

function MenuButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls="mobile-menu"
      aria-label={open ? "Close menu" : "Open menu"}
      data-menu-button=""
      className="btn-icon lg:hidden"
    >
      <span aria-hidden="true" className="relative block h-3 w-4 text-ink">
        <span className={`absolute left-0 h-[1.5px] w-full rounded-full bg-current transition-transform duration-300 ${open ? "top-[5px] rotate-45" : "top-0.5"}`} />
        <span className={`absolute left-0 h-[1.5px] w-full rounded-full bg-current transition-transform duration-300 ${open ? "top-[5px] -rotate-45" : "top-[9px]"}`} />
      </span>
    </button>
  );
}

/**
 * The phone menu (button + sheet) for a top bar that is not the shared header: the M1 Cover's own
 * bar, so the main nav (item 4) is one tap away on the very first phone screen too. Place it in a
 * `relative` full-width bar at the top of the page; the sheet opens below that bar.
 */
export function PhoneMenu() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <MenuButton
        open={open}
        onToggle={() => {
          if (!open) window.scrollTo({ top: 0 });
          setOpen((o) => !o);
        }}
      />
      {open ? <MobileSheet onClose={close} /> : null}
    </>
  );
}

/** Full-height menu sheet below md (no mockup: same language as M1/M3). */
function MobileSheet({ onClose }: { onClose: () => void }) {
  const firstLink = useRef<HTMLAnchorElement>(null);
  const nav = navItems(useRealBetsExist());
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    firstLink.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      onClose();
      // The visible one: the landing has a second (hidden) header button besides the cover's.
      [...document.querySelectorAll<HTMLButtonElement>("[data-menu-button]")].find((b) => b.offsetParent !== null)?.focus();
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onWide = () => mq.matches && onClose();
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onWide);
    return () => {
      root.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onWide);
    };
  }, [onClose]);

  return (
    <div id="mobile-menu" className="sheet-in absolute inset-x-0 top-full flex h-[calc(100dvh-64px)] flex-col border-t border-line bg-canvas lg:hidden">
      <nav aria-label="Main" className="page flex-1 overflow-y-auto pt-2">
        <ul className="divider-y">
          {nav.map((it, i) => (
            <li key={it.href}>
              <Link
                ref={i === 0 ? firstLink : undefined}
                href={it.href}
                onClick={onClose}
                className="flex items-center justify-between py-4 font-display text-[28px] leading-none tracking-[-0.6px] text-ink"
              >
                {it.label}
                <ArrowRight size={18} className="text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="page flex flex-col gap-2.5 border-t border-line pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        <div className="flex items-center justify-between pb-1">
          <span className="t-small text-ink-2">Appearance</span>
          <ThemeToggle />
        </div>
        <SheetActions onClose={onClose} />
      </div>
    </div>
  );
}

/** Phone menu footer: "Get started" + "Connect wallet" without a session; the session pill otherwise. */
function SheetActions({ onClose }: { onClose: () => void }) {
  const session = useSession();
  if (session.ready && session.kind !== "none") return <SessionControl block />;
  return (
    <>
      <Link href="/markets" onClick={onClose} className="btn btn-primary btn-xl w-full">
        Get started
      </Link>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          onClose();
          void session.connectWallet();
        }}
        className="btn btn-paper btn-xl w-full"
      >
        Connect wallet
      </button>
    </>
  );
}

/* ------------------------------------------------------------------------------------------ */

function AppHeader({ openBets: given }: { openBets?: number }) {
  const path = usePathname() ?? "/";
  const own = useOpenBetCount();
  const openBets = given ?? own;
  const nav = navItems(useRealBetsExist());

  return (
    <header className="sticky top-0 z-40 hidden border-b border-line bg-canvas md:block">
      <div className="mx-auto flex h-[63px] max-w-[1440px] items-center justify-between gap-4 px-5 lg:px-8">
        <div className="flex min-w-0 items-center gap-6 lg:gap-8 xl:gap-12">
          <Logo tone="app" />
          <nav aria-label="Main">
            <ul className="flex items-center gap-4 lg:gap-[30px]">
              {nav.map((it) => {
                const active = navActive(path, it);
                const count = it.badge && openBets > 0 ? openBets : 0;
                return (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      aria-current={active ? "page" : undefined}
                      className={`inline-flex items-center gap-[7px] whitespace-nowrap text-[14px] leading-[17px] transition-colors duration-150 hover:text-ink ${
                        active ? "font-medium text-ink" : "text-ink-2"
                      }`}
                    >
                      {it.label}
                      {count > 0 ? (
                        <span className="count-badge" aria-label={`${count} open`}>
                          {count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <HeaderSearch />
          <Link href="/bets" className="btn-icon relative max-lg:!hidden" aria-label={openBets > 0 ? `My bets: ${openBets} open` : "My bets"}>
            <Bell size={16} />
            {openBets > 0 ? <span aria-hidden="true" className="absolute right-[8px] top-[8px] size-[7px] rounded-full border-[1.5px] border-card bg-down" /> : null}
          </Link>
          <ThemeToggle bordered />
          <SessionControl />
        </div>
      </div>
    </header>
  );
}

/** "Search markets  ⌘K" — submits to /markets?q=…; ⌘K / Ctrl+K (and "/") focus it from anywhere. */
function HeaderSearch() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        return;
      }
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <form
      role="search"
      className="field hidden w-[220px] gap-[9px] bg-card xl:flex 2xl:w-[300px]"
      style={{ borderColor: "var(--c-line)" }}
      onSubmit={(e) => {
        e.preventDefault();
        const s = q.trim();
        router.push(s ? `/markets?q=${encodeURIComponent(s)}` : "/markets");
      }}
    >
      <Search size={15} className="shrink-0 text-ink-3" />
      <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search markets" aria-label="Search markets" aria-keyshortcuts="Meta+K Control+K /" className="!text-[14px]" />
      <kbd className="kbd" aria-hidden="true">
        ⌘K
      </kbd>
    </form>
  );
}
