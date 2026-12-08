import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { cache } from "react";
import { Header } from "@/components/chrome/Header";
import { SiteFooter } from "@/components/chrome/SiteFooter";
import { ShareScreen } from "@/components/share/ShareScreen";
import type { ShareResponse } from "@/lib/api-types";
import { pct, usd } from "@/lib/format";
import { track } from "@/server/analytics";
import { getDeps } from "@/server/deps";
import { isApiError } from "@/server/http";
import { loadShare } from "@/server/share";

interface Props {
  readonly params: Promise<{ code: string }>;
}

/** One load per request, shared by generateMetadata and the page. Null = not shareable (404). */
const getShare = cache(async (code: string): Promise<ShareResponse | null> => {
  try {
    return await loadShare(getDeps(), code);
  } catch (err) {
    if (isApiError(err) && err.status === 404) return null;
    throw err;
  }
});

/** Absolute origin for OG URLs: NEXT_PUBLIC_SITE_URL, else the request's host. */
async function origin(): Promise<URL> {
  const env = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (env) {
    try {
      return new URL(env);
    } catch {
      /* fall through */
    }
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return new URL(`${proto}://${host}`);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const s = await getShare(code);
  if (!s) return { title: "Bet not found", robots: { index: false } };
  const base = await origin();
  const description = [
    s.chanceAtEntry !== null ? `${pct(s.chanceAtEntry)} chance at entry (from price distance)` : null,
    s.live && s.liveChance !== null ? `now ${pct(s.liveChance)}` : s.statusLabel,
    `stake ${usd(s.stake)}`,
    "A real Phoenix order on Solana.",
  ]
    .filter(Boolean)
    .join(" · ");
  const image = { url: new URL(`/api/og/${encodeURIComponent(s.code)}`, base).toString(), width: 1200, height: 630, alt: s.question };
  return {
    metadataBase: base,
    title: s.question,
    description,
    robots: { index: false },
    openGraph: { title: s.question, description, type: "website", url: `/b/${s.code}`, siteName: "Before", images: [image] },
    twitter: { card: "summary_large_image", title: s.question, description, images: [image.url] },
  };
}

/** /b/{code}: the share page (PLAN §5.2 F10/F11). */
export default async function SharePage({ params }: Props) {
  const { code } = await params;
  const s = await getShare(code);
  if (!s) notFound();
  after(() => track(getDeps(), "share_opened", { props: { code: s.code, symbol: s.symbol, status: s.status } }));
  return (
    <>
      <Header />
      <main id="main" className="page pb-24 pt-14">
        <ShareScreen initial={s} />
      </main>
      <SiteFooter />
    </>
  );
}
