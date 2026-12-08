"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { WhyChanceTrigger, WhyExplainer } from "@/components/why";
import { useMarkets } from "@/lib/hooks/use-markets";
import { useQuote } from "@/lib/hooks/use-quote";
import { headlineLevels, type Direction } from "@/lib/levels";

export function WhyPreview() {
  const sp = useSearchParams();
  const symbol = sp.get("symbol") ?? "SOL";
  const direction: Direction = sp.get("d") === "down" ? "down" : "up";
  const stake = Number(sp.get("s") ?? 10) || 10;
  const markets = useMarkets();
  const market = markets.data?.markets.find((m) => m.symbol === symbol);
  const head = market ? headlineLevels(market.mark) : null;
  const upper = Number(sp.get("u")) || head?.upper;
  const lower = Number(sp.get("l")) || head?.lower;
  const req = upper && lower ? { symbol, direction, upper, lower, stake } : null;
  const quote = useQuote(req);
  const [open, setOpen] = useState(sp.get("open") === "1");

  if (!req) return <p className="text-ink-2">Loading markets…</p>;
  const q = quote.data;
  return (
    <div className="flex flex-col items-start gap-6">
      <p className="text-[14px] text-ink-2">
        {symbol} {direction} · {req.upper} / {req.lower} · stake ${stake} · quote {q ? `${(q.chance * 100).toFixed(1)}% (${quote.source})` : "…"}
      </p>
      <WhyChanceTrigger {...req} chance={q?.chance ?? 0.5} quote={q} />
      <WhyExplainer {...req} quote={q} open={open && !!q} onClose={() => setOpen(false)} />
    </div>
  );
}
