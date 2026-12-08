import Link from "next/link";
import type { ReactNode } from "react";
import { SupportLink } from "../support/SupportLink";
import { Logo } from "../ui/Logo";
import { Github, MessageCircle, Send, Twitter } from "../ui/icons";
import { RealBetsOnly } from "./RealBetsOnly";

type FooterLink = { label: string; href: string; support?: boolean; external?: boolean; /** Only once a real mainnet bet exists (user fix #7). */ realOnly?: boolean };

/** Columns exactly as the mockup's footer (01 Home "Footer" FBly7), wired to real routes. */
const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Markets", href: "/markets" },
      { label: "My bets", href: "/bets" },
      { label: "Leaderboard", href: "/leaderboard", realOnly: true },
      { label: "Proof", href: "/proof", realOnly: true },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "How it works", href: "/#how-it-works" },
      { label: "How odds work", href: "/#fair-odds" },
      { label: "Fees", href: "/faq#fees" },
      { label: "FAQ", href: "/faq" },
    ],
  },
  {
    title: "Company",
    links: [
      // Every link goes where its label says: About → "What is Before?", GitHub only when a public repo URL is set.
      { label: "About", href: "/faq#what" },
      ...(process.env.NEXT_PUBLIC_GITHUB_URL ? [{ label: "GitHub", href: process.env.NEXT_PUBLIC_GITHUB_URL, external: true }] : []),
      { label: "Contact", href: "/faq#support", support: true },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Terms", href: "/terms" },
      { label: "Privacy", href: "/privacy" },
      { label: "Risk disclosure", href: "/risk" },
      { label: "Restricted regions", href: "/terms#restricted-regions" },
    ],
  },
];

const SOCIAL: { label: string; href: string | undefined; icon: ReactNode }[] = [
  { label: "Before on X", href: process.env.NEXT_PUBLIC_X_URL, icon: <Twitter size={15} /> },
  { label: "Before on Telegram", href: process.env.NEXT_PUBLIC_TELEGRAM_URL, icon: <Send size={15} /> },
  { label: "Before on GitHub", href: process.env.NEXT_PUBLIC_GITHUB_URL, icon: <Github size={15} /> },
  { label: "Before on Discord", href: process.env.NEXT_PUBLIC_DISCORD_URL, icon: <MessageCircle size={15} /> },
];

const SOCIALS = SOCIAL.filter((x): x is { label: string; href: string; icon: ReactNode } => !!x.href);

const linkCls = "text-[14px] leading-[17px] text-ink-2 transition-colors hover:text-ink";

/**
 * Footer (design.pen FBly7), on the canvas: 72 / 56 / 40 padding, 64 px between the rows.
 * Top: logo + tagline (Inter 14 ink-3; the mockup's 60 px shader mark beside it is gone, user fix #13:
 * the logo shows once, with its own mark), and four link columns (head 13/600 ink, links 14 ink-2, 12 px apart, 80 px between columns).
 * Bottom (hairline above, 24 px): the risk disclosure (12/1.6 ink-3, 680 px — required copy) and,
 * right-aligned, the 34 px social rings that have a real URL (none by default) and the copyright (no status chip: there is no real status feed to read).
 */
export function SiteFooter() {
  return (
    <footer className="mt-auto">
      <div className="page flex flex-col gap-12 pb-10 pt-14 md:gap-16 md:pt-[72px]">
        <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col items-start gap-3.5">
            <Logo />
            <p className="text-[14px] leading-[17px] text-ink-3">Price-race markets on Solana, settled by Phoenix.</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-10 gap-y-8 sm:flex sm:gap-x-20">
            {COLUMNS.map((col) => (
              <div key={col.title} className="flex flex-col gap-3">
                <h2 className="text-[13px] font-semibold leading-4 text-ink">{col.title}</h2>
                <ul className="flex flex-col gap-3">
                  {col.links.map((l) => {
                    const item = (
                      <li key={l.label} className="flex">
                        {l.support ? (
                          <SupportLink where="footer" bare className={linkCls}>
                            {l.label}
                          </SupportLink>
                        ) : l.external ? (
                          <a href={l.href} target="_blank" rel="noopener noreferrer" className={linkCls}>
                            {l.label}
                          </a>
                        ) : (
                          <Link href={l.href} className={linkCls}>
                            {l.label}
                          </Link>
                        )}
                      </li>
                    );
                    return l.realOnly ? <RealBetsOnly key={l.label}>{item}</RealBetsOnly> : item;
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="flex flex-col gap-8 border-t border-line pt-6 md:flex-row md:justify-between md:gap-20">
          <p className="max-w-[680px] text-[12px] leading-[1.6] text-ink-3">
            Risk disclosure. Each bet is a leveraged perpetual-futures position on Phoenix with isolated margin. You can lose your whole
            stake, and in fast markets the exit price can slip past your floor. Chances assume random price movement and are not a
            forecast or advice. Fees are shown separately before you confirm. Not available to persons in restricted regions.
          </p>
          <div className="flex flex-col items-start gap-4 md:items-end">
            {/* Only real social links (set by env): no icon pretends to be a channel that doesn't exist. */}
            {SOCIALS.length > 0 ? (
              <ul className="flex gap-2">
                {SOCIALS.map((s) => (
                  <li key={s.label}>
                    <a href={s.href} target="_blank" rel="noopener noreferrer" aria-label={s.label} className="social-ring">
                      {s.icon}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-[12px] leading-[15px] text-ink-3">© 2026 Before Labs</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
