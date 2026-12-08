import type { Metadata } from "next";
import Link from "next/link";
import { DocPage, type DocSection } from "@/components/legal/DocPage";

export const metadata: Metadata = { title: "Privacy (draft)", description: "Draft privacy notice: what Before stores (wallet, IP country, signatures) and why." };

/** PLAN §11.2: privacy notice covering the wallet / IP / signature data we store; feed privacy. */
const SECTIONS: DocSection[] = [
  {
    id: "summary",
    title: "In short",
    body: (
      <p>
        We store what we need to run bets and to meet the region rules: your wallet address, the eligibility message you signed, the country your
        request came from, and your bets. We don&apos;t ask for your name or email, we don&apos;t sell data, and we don&apos;t use third-party analytics or
        advertising trackers.
      </p>
    ),
  },
  {
    id: "collect",
    title: "What we collect",
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong className="font-medium text-ink">Wallet address</strong> when you connect, and the bets it places (prices, stake, status, transaction
          signatures, results).
        </li>
        <li>
          <strong className="font-medium text-ink">Eligibility attestation</strong>: the exact message you signed (18+, not in a restricted region, no
          VPN, terms accepted), its signature, its version and when you signed it.
        </li>
        <li>
          <strong className="font-medium text-ink">Country</strong> derived from your IP address by our hosting provider, stored with the attestation.
          Your IP address itself is used briefly for rate limiting and is not stored with your bets.
        </li>
        <li>
          <strong className="font-medium text-ink">Product events</strong>: page and button events (for example &ldquo;quote&rdquo;, &ldquo;bet confirmed&rdquo;,
          &ldquo;support clicked&rdquo;) with a random session id and, once connected, your wallet address. They are kept in our own database.
        </li>
        <li>
          <strong className="font-medium text-ink">On your device</strong>: your light/dark theme choice in local storage. No advertising cookies.
        </li>
      </ul>
    ),
  },
  {
    id: "public",
    title: "What is public anyway",
    body: (
      <>
        <p>
          Solana is a public blockchain: every bet&apos;s transactions, amounts and wallet are visible to anyone, forever. Before also lists every
          bet on <Link href="/proof" className="text-ink underline underline-offset-4">Proof</Link> with a shortened wallet address and its Solscan
          links.
        </p>
        <p>
          The live feed on the home page is delayed by about 10 seconds, shows shortened wallets and stake ranges instead of exact stakes. A
          share page (/b/…) exists only for bets you choose to share.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "Why we use it",
    body: (
      <ul className="list-disc space-y-1 pl-5">
        <li>to build, track and settle your bets and show them back to you;</li>
        <li>to enforce the age and region rules and keep a record that you accepted them;</li>
        <li>to prevent abuse (rate limits) and to fix problems;</li>
        <li>to count usage in aggregate (for example distinct wallets and settled bets on the stats page).</li>
      </ul>
    ),
  },
  {
    id: "processors",
    title: "Who else handles it",
    body: (
      <p>
        Our hosting and database providers store it for us. To build and track bets we send your wallet address to Phoenix&apos;s API and to a
        Solana RPC provider. If we add a sanctions-screening service, it will receive your wallet address only. We don&apos;t share data with
        anyone else unless the law requires it.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <p>
        Bet records and attestations are kept while the service runs and as long as needed for legal obligations. Product events are kept for up
        to 12 months. You can ask us to delete off-chain data linked to your wallet; we can&apos;t change what is on the blockchain.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Your choices and contact",
    body: (
      <p>
        You can ask what we hold about your wallet, or ask us to correct or delete it, through our{" "}
        <Link href="/faq#support" className="text-ink underline underline-offset-4">
          support channel
        </Link>
        . We may ask you to sign a message to prove the wallet is yours.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return <DocPage eyebrow="Privacy" title="Privacy notice" intro="What Before stores about you, why, and for how long." sections={SECTIONS} />;
}
