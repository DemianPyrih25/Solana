import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, type DocSection } from "@/components/legal/DocPage";

export const metadata: Metadata = { title: "Risks (draft)", description: "What can go wrong with a Before bet, in plain words." };

/** PLAN §11.1 risks and §11.2 compliance, written for bettors. Vocabulary per §5.3 except where precision needs the term. */
const SECTIONS: DocSection[] = [
  {
    id: "stake",
    title: "You can lose your whole stake",
    body: (
      <p>
        Each bet is a leveraged position on Phoenix&apos;s perpetual-futures market with isolated margin. If the price touches your floor first, you get
        back only part of the stake (the If wrong amount on the ticket). If the price gaps past the floor faster than the floor order can fill, you get back
        $0. Your trading loss can&apos;t exceed the stake, because nothing else sits in the bet&apos;s account.
      </p>
    ),
  },
  {
    id: "chance",
    title: "The chance is a model, not a forecast",
    body: (
      <p>
        The chance comes from the distances to your target and your floor, b ÷ (a + b), and assumes the price moves randomly with no drift. Real markets trend, jump and react to news. A
        bet shown at 33% can lose many times in a row.
      </p>
    ),
  },
  {
    id: "amounts",
    title: "If right and If wrong amounts are estimates",
    body: (
      <p>
        The amounts you see are computed at the quote, net of trading fees and the funding we expect. The target exit can fill up to 0.5% worse
        than the target (the ticket shows an &ldquo;at least&rdquo; amount); the floor order can fill worse in fast markets; and funding can be higher than
        expected, especially on bets that stay open for a long time.
      </p>
    ),
  },
  {
    id: "funding",
    title: "Funding changes over time",
    body: (
      <p>
        Up and down positions pay each other a small hourly funding fee. When it spikes, the cost of holding grows and the safety buffer between
        your floor and a forced close shrinks. Bets are sized assuming funding far above today&apos;s rate, and My bets recommends cashing out if the
        buffer gets thin, but a long, extreme funding spike can still reduce what you get back.
      </p>
    ),
  },
  {
    id: "exchange",
    title: "Exchange and network risk",
    body: (
      <p>
        Bets live on Phoenix and Solana. Phoenix may pause a market, close or reduce positions, or change fees and limits; the network can be
        congested; software (Phoenix&apos;s, Solana&apos;s, your wallet&apos;s or ours) can have bugs. While a market is paused your bet waits and can&apos;t be
        cashed out. Before holds no funds and can&apos;t reverse anything on chain.
      </p>
    ),
  },
  {
    id: "costs",
    title: "Costs outside the stake",
    body: (
      <p>
        Network fees and first-bet account setup are paid in SOL from your wallet. Proceeds go to your Before balance on Phoenix; withdrawing them
        to your wallet costs $0.50 (Phoenix fee) and may be queued. These are shown before you sign and are never taken from the stake.
      </p>
    ),
  },
  {
    id: "legal",
    title: "Legal and tax",
    body: (
      <p>
        Products like this may be treated as gambling or as derivatives where you live. You are responsible for using Before only where it is
        allowed and for any taxes. Before is not available in the United States, Canada, the United Kingdom or sanctioned regions. See the{" "}
        <Link href="/terms" className="text-ink underline underline-offset-4">
          terms
        </Link>
        .
      </p>
    ),
  },
  {
    id: "play-safe",
    title: "Bet only what you can lose",
    body: (
      <p>
        Stakes are capped at $100 per bet and one open bet per coin. Treat every stake as money you may not get back. If betting stops being fun,
        take a break.
      </p>
    ),
  },
];

export default function RiskPage() {
  return (
    <DocPage
      eyebrow="Risk summary"
      title={
        <>
          Read this <span className="before-word">before</span> you bet.
        </>
      }
      intro="What can go wrong with a Before bet, in plain words."
      sections={SECTIONS}
    />
  );
}
