import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, type DocSection } from "@/components/legal/DocPage";

export const metadata: Metadata = { title: "Terms (draft)", description: "Draft terms of use for Before, an independent interface to Phoenix." };

const L = ({ href, children }: { href: string; children: string }) =>
  href.startsWith("http") ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-ink underline underline-offset-4">
      {children}
    </a>
  ) : (
    <Link href={href} className="text-ink underline underline-offset-4">
      {children}
    </Link>
  );

/** PLAN §11.2 (one-page Terms draft, labelled pre-counsel), D12 (eligibility), §7.8 (no custody). */
const SECTIONS: DocSection[] = [
  {
    id: "about",
    title: "1. What Before is",
    body: (
      <>
        <p>
          Before is an independent interface. It shows a bet as a question between two prices and builds the Solana transactions that place,
          track and close it on Phoenix, a third-party perpetual-futures exchange. Orders execute on Phoenix, not on Before.
        </p>
        <p>
          Before is non-custodial. It never holds your funds or your keys: your wallet signs every transaction, and stakes and proceeds sit in
          your own Phoenix account. Phoenix&apos;s own{" "}
          <L href="https://www.phoenix.trade/terms-of-service">terms of service</L> also apply to your use of Phoenix.
        </p>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "2. Who may use it",
    body: (
      <>
        <p>To place real bets you must:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>be at least 18 years old;</li>
          <li id="restricted-regions" className="scroll-mt-24">
            not be located in, or a resident or citizen of, the United States, Canada, the United Kingdom or a sanctioned region (including Cuba,
            Iran, North Korea, Syria, Russia, Belarus, Crimea and the occupied regions of Ukraine; the list is not exhaustive);
          </li>
          <li>not use a VPN, proxy, Tor or any other tool to hide your location;</li>
          <li>be allowed to use products like this where you live.</li>
        </ul>
        <p>
          You confirm this by signing a message with your wallet before your first bet. We check your region on every request that builds a
          transaction. Visitors from restricted regions get simulation mode, which never builds a transaction.
        </p>
      </>
    ),
  },
  {
    id: "bets",
    title: "3. What a bet is",
    body: (
      <>
        <p>
          Each bet is a leveraged perpetual-futures position on Phoenix with isolated margin, opened with a target order at one price and a stop
          order at the other. Your stake is the collateral moved into that isolated account and is the most you can lose from trading. The
          chance shown is computed from price distance and is not a forecast or a promise.
        </p>
        <p>
          The get-back amounts are estimates at the time of the quote, net of expected fees and funding. Actual results depend on fills, fees and
          funding and can differ, as described in <L href="/risk">Risks</L>.
        </p>
      </>
    ),
  },
  {
    id: "fees",
    title: "4. Fees",
    body: (
      <p>
        Before earns a builder fee of 5 basis points of position size on each opening and closing trade, collected by Phoenix. Phoenix charges its
        own trading, funding and withdrawal fees. Solana network fees and account rent are paid by your wallet. All of these are shown before you
        sign.
      </p>
    ),
  },
  {
    id: "exchange",
    title: "5. Phoenix and the network",
    body: (
      <p>
        Phoenix may pause markets, close or reduce positions, or change its rules, fees and limits. The Solana network may be slow or unavailable.
        Before does not control either and cannot reverse transactions. If Phoenix closes a bet, My bets shows it as &ldquo;Closed by exchange&rdquo;.
      </p>
    ),
  },
  {
    id: "no-advice",
    title: "6. No advice",
    body: <p>Nothing on Before is investment, financial, legal or tax advice. You decide every bet and are responsible for your own taxes.</p>,
  },
  {
    id: "use",
    title: "7. Acceptable use",
    body: (
      <p>
        Don&apos;t use Before to break the law or sanctions, to get around the region checks, to manipulate markets, or to interfere with the service
        (for example by scraping it at high rates or probing it for weaknesses). We may block access that does.
      </p>
    ),
  },
  {
    id: "availability",
    title: "8. Availability and liability",
    body: (
      <p>
        Before is an early product, provided &ldquo;as is&rdquo;, without warranties. It may change, pause or stop. To the extent the law allows, we are
        not liable for losses from market moves, exchange actions, network failures, wallet issues or your own mistakes. Nothing here limits rights
        you have by law that can&apos;t be limited.
      </p>
    ),
  },
  {
    id: "changes",
    title: "9. Changes and contact",
    body: (
      <p>
        We will update these terms as the product changes and ask you to sign again when they change materially. Questions: see{" "}
        <L href="/faq#support">how to reach us</L>.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <DocPage
      eyebrow="Terms of use"
      title="Terms of use"
      intro="The rules for using Before. Please also read the risk summary and the privacy notice."
      sections={SECTIONS}
    />
  );
}
