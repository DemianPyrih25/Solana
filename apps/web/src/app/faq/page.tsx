import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, type DocSection } from "@/components/legal/DocPage";
import { Nums } from "@/components/ui/Nums";
import { SUPPORT_URL } from "@/lib/support";

export const metadata: Metadata = {
  title: "FAQ",
  description: "How odds work, the most you can lose, where your money is, fees, regions, what happens if the floor order doesn't fill, and how to reach support.",
};

const A = ({ href, children }: { href: string; children: string }) => (
  <Link href={href} className="text-ink underline underline-offset-4">
    {children}
  </Link>
);

/**
 * PLAN §5.4: max loss, where my money is, withdrawal fee, regions, "what if the floor order doesn't fill", fees.
 * Daily-use vocabulary (DESIGN-PORT): Target / Floor, "If right / If wrong", and the chance explained as in
 * the "Why X%?" explainer: distances to the target and the floor, b ÷ (a + b), no drift, fees separate.
 */
const SECTIONS: DocSection[] = [
  {
    id: "what",
    title: "What is a Before bet?",
    body: (
      <>
        <p>
          <Nums>
            A question between two prices: &ldquo;Will SOL hit $70 before $58?&rdquo; You pick the coin, a target and a floor. If the price
            touches your target first you were right, and you get back more than your stake. If it touches the floor first you were wrong, and you
            get back less.
          </Nums>
        </p>
        <p>
          Under the hood each bet is designed as a real order on Phoenix, a Solana exchange (real bets are switched off for now; the demo uses live prices): a small position in its own isolated account with two exit orders
          attached, one at the target and one at the floor. Whichever one Phoenix&apos;s mark price touches first settles it. Before runs no resolution step and holds
          no funds.
        </p>
      </>
    ),
  },
  {
    id: "max-loss",
    title: "What is the most I can lose?",
    body: (
      <>
        <p>
          Your stake. It is the only money moved into the bet&apos;s account, and nothing else can be taken from it. Before you sign you see two
          amounts: <strong className="font-medium text-ink">If right</strong>, your profit if the target comes first, and{" "}
          <strong className="font-medium text-ink">If wrong</strong>, your loss if the floor comes first, each with what you get back
          under it.
        </p>
        <p>
          <Nums>
            The worst case is $0 back: if the price jumps past the floor so fast that the floor order can&apos;t fill, you lose the stake and nothing
            more. Bets are sized so that this needs a jump of more than 1% past the floor, but it can happen. See <A href="/risk">Risks</A>.
          </Nums>
        </p>
        <p>Network costs (a little SOL for transaction fees and, on your first bet on a coin, account setup) are shown separately and are not part of the stake.</p>
      </>
    ),
  },
  {
    id: "chance",
    title: "Where does the chance come from?",
    body: (
      <>
        <p>
          From two distances. Call <em>a</em> the distance from the live price to your target and <em>b</em> the distance from the live price to
          your floor. The closer price is touched first more often, and your chance is the floor&apos;s share of the range:{" "}
          <span className="num whitespace-nowrap font-mono text-[14px] text-ink">b ÷ (a + b)</span>.
        </p>
        <p>
          <Nums>
            For example, with SOL at $61.83 a $70 target is 8.17 away and a $58 floor is 3.83 away, so the chance is{" "}
            <span className="num whitespace-nowrap font-mono text-[14px] text-ink">3.83 ÷ (8.17 + 3.83) = 31.9%</span>.
          </Nums>
        </p>
        <p>
          <Nums>
            No direction is assumed (no drift): up and down moves are equally likely, so only distance matters. It is not a forecast. Fees and
            expected funding are shown separately on the ticket and never change the chance; they are already taken out of the If right and If
            wrong amounts. Tap &ldquo;Why 31.9%?&rdquo; next to any chance to watch it play out on 1,000 simulated price paths.
          </Nums>
        </p>
      </>
    ),
  },
  {
    id: "where-is-my-money",
    title: "Where is my money after a bet settles?",
    body: (
      <>
        <p>
          In your Before balance, which is your own account on Phoenix (not a Before account: we never hold funds). It is not sent straight back
          to your wallet. You can use it for the next bet without paying anything extra, or withdraw it to your wallet.
        </p>
        <p>
          Each bet links to Solscan, so you can check every transaction yourself. Your bets are listed on <A href="/bets">My bets</A>.
        </p>
      </>
    ),
  },
  {
    id: "withdraw",
    title: "Does withdrawing cost anything?",
    body: (
      <p>
        <Nums>
          Yes. Phoenix charges a withdrawal fee of $0.50 per withdrawal to your wallet (the current figure; we show it before you withdraw), and
          withdrawals may be queued. Keeping your balance for the next bet avoids the fee.
        </Nums>
      </p>
    ),
  },
  {
    id: "fees",
    title: "What are the fees?",
    body: (
      <>
        <p>
          <Nums>
            Each bet pays Phoenix&apos;s trading fee and Before&apos;s fee (5 basis points, 0.05%, of the position size) when it opens and again when it closes.
            It also pays or receives funding, a small hourly payment between &ldquo;up&rdquo; and &ldquo;down&rdquo; positions. The ticket shows them together as
            &ldquo;Fees + est. funding&rdquo;, and the If right and If wrong amounts are already net of them.
          </Nums>
        </p>
        <p>Separately you pay Solana network fees in SOL and, on the first bet on a coin, a one-time account setup cost. Both are shown before you sign.</p>
      </>
    ),
  },
  {
    id: "stop-fill",
    title: "What if the floor order doesn't fill?",
    body: (
      <>
        <p>
          <Nums>
            The floor is an exit order that fires when the price touches it. In a very fast move it can fill at a worse price than the floor (you get
            back a little less than the If wrong amount) or not fill at all. If the price keeps going, Phoenix closes the position before it can lose more than the stake:
            you get back $0. You can never owe more than the stake.
          </Nums>
        </p>
        <p>
          If your target is touched but the exit doesn&apos;t fill, My bets shows &ldquo;Target reached, tap to collect&rdquo;: one signature closes it at the
          live price.
        </p>
      </>
    ),
  },
  {
    id: "cash-out",
    title: "Can I get out early?",
    body: (
      <p>
        Yes. My bets shows &ldquo;Cash out now&rdquo; with the live value next to what you can expect if you hold. Cashing out is one signature; the
        proceeds go to your Before balance.
      </p>
    ),
  },
  {
    id: "how-long",
    title: "How long does a bet take?",
    body: (
      <p>
        Until the price touches your target or your floor. There is no timer. The ticket shows how long bets like yours usually take (&ldquo;Half of
        bets like this settle within ~3 days&rdquo;). Closer prices settle faster but cost more in fees, so very close prices are blocked.
      </p>
    ),
  },
  {
    id: "limits",
    title: "Are there limits?",
    body: (
      <p>
        <Nums>
          Stakes are $5 to $100 per bet. You can have one open bet per coin (SOL, ETH, BTC) at a time, and not while you hold another position in the
          same coin on Phoenix. The target and the floor must each be at least 0.5% from the live price.
        </Nums>
      </p>
    ),
  },
  {
    id: "regions",
    title: "Who can use Before?",
    body: (
      <>
        <p>
          Adults (18+) outside restricted regions. Before is not available in the United States, Canada, the United Kingdom or sanctioned regions
          (including Cuba, Iran, North Korea, Syria, Russia, Belarus, Crimea and the occupied regions of Ukraine), and not through a VPN, proxy or
          Tor.
        </p>
        <p>
          Visitors from restricted regions see simulation mode: live quotes and simulated bets that place no order, plus the public list of real
          bets on <A href="/proof">Proof</A>.
        </p>
      </>
    ),
  },
  {
    id: "wallets",
    title: "Which wallets work?",
    body: (
      <p>
        Solana wallets that support the Wallet Standard: Solflare, Phantom and Backpack. You need USDC on Solana for the stake and a little SOL for
        network costs. Your wallet signs every transaction; Before never holds your keys.
      </p>
    ),
  },
  {
    id: "support",
    title: "How do I get help?",
    body: SUPPORT_URL ? (
      <p>
        Message the team on our{" "}
        <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-4">
          support channel
        </a>
        . Include the bet&apos;s Solscan link if your question is about a bet. We will never ask for your seed phrase or private key.
      </p>
    ) : (
      <p>
        Our support channel opens with the public launch. Until then, reach the team through the Before project page of the Solana hackathon, and
        include the bet&apos;s Solscan link if your question is about a bet. We will never ask for your seed phrase or private key.
      </p>
    ),
  },
];

export default function FaqPage() {
  return (
    <DocPage
      eyebrow="Help"
      title={
        <>
          Questions, answered <span className="before-word">before</span> you bet.
        </>
      }
      intro="Short answers about how a bet works, what it costs, and where your money is."
      sections={SECTIONS}
    />
  );
}
