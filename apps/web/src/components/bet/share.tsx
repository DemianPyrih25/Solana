"use client";

import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { level, pct, usd, usdShort } from "@/lib/format";
import { useResolvedTheme } from "@/lib/hooks/use-theme";
import { Art } from "../ui/Art";
import { Arrow, LinkIcon } from "./icons";
import { Nums } from "../ui/Nums";

const noop = () => () => undefined;
/** The public origin when configured (NEXT_PUBLIC_SITE_URL), so share links never point at a dev or preview host. */
const SITE = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || null;
/** {origin}/b/{code}: the share link (a Solana Action / Blink unfurls from it). NEXT_PUBLIC_SITE_URL, else this page's origin (before.bet on the server). */
export function useShareUrl(code: string): string {
  const origin = useSyncExternalStore(noop, () => SITE ?? window.location.origin, () => SITE ?? "https://before.bet");
  return `${origin}/b/${code}`;
}
export const bare = (url: string) => url.replace(/^https?:\/\//, "");

export function xIntent(text: string, url: string): string {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
}
export function telegramShare(text: string, url: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

/** Copy to clipboard and say so for 1.6 s. */
export function useCopy(): [boolean, (text: string) => void] {
  const [done, setDone] = useState(false);
  const copy = useCallback((text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setDone(true);
      window.setTimeout(() => setDone(false), 1600);
    });
  }, []);
  return [done, copy];
}

/** "$70 before $58?" in the display face, sage target, "before" in ink-2, clay stop; prices `.num`. */
export function Levels2({ target, stop, q = true, className = "" }: { target: number; stop: number; q?: boolean; className?: string }) {
  return (
    <span className={className}>
      <span className="num text-up">{level(target)}</span> <span className="before-word">before</span>{" "}
      <span className="text-down">
        <span className="num">{level(stop)}</span>
        {q ? "?" : ""}
      </span>
    </span>
  );
}

/** 07 "Blink Preview" card (what the post unfurls to in a feed). The chips are a picture, not buttons. */
export function BlinkPreview({
  symbol,
  mark,
  tick,
  target,
  stop,
  chance,
  stake,
  back,
  backWrong,
  url,
}: {
  symbol: string;
  mark: string;
  tick?: number;
  target: number;
  stop: number;
  chance: number;
  stake: number;
  back: number;
  backWrong: number;
  url: string;
}) {
  void tick;
  const dark = useResolvedTheme() === "dark";
  return (
    <figure aria-label="Preview of the post in a feed" className="overflow-hidden rounded-btn bg-card shadow-preview">
      <div className="relative h-[196px] overflow-hidden">
        <Art name="share" className="absolute inset-0 size-full object-cover" />
        {/* Dark mockup (f0vHO "OG Share Card"): the same art at 85 % under a #121211 70 % veil. */}
        {dark ? <span aria-hidden="true" className="absolute inset-0 bg-[#121211b3]" /> : null}
        <p className="absolute left-3.5 top-3.5 rounded-md bg-glass px-2.5 py-1 font-display text-[21px] leading-[26px] tracking-[-0.6px] text-ink">
          <Levels2 target={target} stop={stop} />
        </p>
        <p className="absolute right-3.5 top-[18px] flex items-center gap-1.5 rounded-full bg-glass px-2 py-[3px] text-[12px] leading-[15px] text-ink-2">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
          <span>
            {symbol} <span className="num">{mark}</span> · live
          </span>
        </p>
        <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="num text-[40px] leading-none tracking-[-1px] text-ink">{pct(chance)}</p>
            <p className="whitespace-nowrap text-[12px] leading-[15px] text-ink-2">
              chance {symbol} hits <span className="num">{level(target)}</span> first
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-0.5 rounded-md bg-glass-2 px-2.5 py-2">
            <p className="num text-[15px] leading-[18px] text-ink">
              {usdShort(stake)} <Arrow /> {usd(back)}
            </p>
            <p className="whitespace-nowrap text-[12px] leading-[15px] text-up-text">
              <span className="num">+{usd(back - stake)}</span> if right · max loss <span className="num">{usdShort(Math.round((stake - backWrong) * 100) / 100)}</span>
            </p>
          </div>
        </div>
      </div>
      <figcaption className="flex flex-col gap-3 px-4 pb-4 pt-4">
        <div className="flex flex-col gap-1">
          <p className="font-mono text-[12px] leading-4 text-ink-3">{bare(url).split("/")[0]}</p>
          <p className="text-[15px] font-semibold leading-[18px] text-ink">
            Will {symbol} hit <span className="num">{level(target)}</span> before <span className="num">{level(stop)}</span>?
          </p>
          <p className="text-[13px] leading-4 text-ink-2">
            <Nums>
              {pct(chance)} chance · If right +{usd(Math.max(0, back - stake))} · get back {usd(back)}
            </Nums>
          </p>
        </div>
        <div className="flex gap-1.5" aria-hidden="true">
          {[10, 25, 50].map((s) => (
            <span key={s} className="num flex h-8 flex-1 items-center justify-center rounded-full border border-line-2 text-[12px] text-ink">
              ${s}
            </span>
          ))}
        </div>
        <span aria-hidden="true" className="flex h-9 items-center justify-center rounded-full bg-ink text-[13px] font-medium text-on-ink">
          <span>
            Bet on <span className="num">{level(target)}</span> first
          </span>
        </span>
      </figcaption>
    </figure>
  );
}

/** M6/M9 dashed Blink strip: thumbnail + title + link. */
export function BlinkStrip({ title, body, url }: { title: ReactNode; body: string; url: string }) {
  const dark = useResolvedTheme() === "dark";
  return (
    <div className="flex items-center gap-3.5 rounded-card border border-dashed border-line-2 p-3">
      <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-md">
        <Art name="share" small className="absolute inset-0 size-full object-cover" />
        {dark ? <span aria-hidden="true" className="absolute inset-0 bg-[#121211b3]" /> : null}
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="font-display text-[16px] leading-5 tracking-[-0.2px] text-ink">{title}</p>
        <p className="text-[12px] leading-4 text-ink-3">{body}</p>
        <p className="truncate font-mono text-[12px] leading-4 text-ink-2">{bare(url)}</p>
      </div>
    </div>
  );
}

/** The link row on the night share panel: link + Copy. */
export function LinkRow({ url, onNight = true }: { url: string; onNight?: boolean }) {
  const [copied, copy] = useCopy();
  return (
    <div className={`flex h-[38px] items-center gap-2.5 rounded-field border px-3.5 ${onNight ? "border-night-line bg-night-2" : "border-line bg-canvas"}`}>
      <LinkIcon size={13} className={onNight ? "text-on-night-2" : "text-ink-3"} />
      <span className={`min-w-0 flex-1 truncate font-mono text-[12px] font-normal ${onNight ? "text-on-night" : "text-ink"}`}>{bare(url)}</span>
      <button type="button" onClick={() => copy(url)} className={`text-[12px] ${onNight ? "text-on-night-2 hover:text-on-night" : "text-ink-2 hover:text-ink"}`} aria-live="polite">
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
