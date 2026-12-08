"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { toFlowError } from "@/lib/bet-flow/errors";
import {
  attestationNeeded,
  signAttestation,
  type FlowDeps,
} from "@/lib/bet-flow/flow";
import { price as fmtPrice } from "@/lib/format";
import { useGeo } from "@/lib/geo/GeoProvider";
import { walletApi } from "@/lib/wallet/api";
import type { WalletConnector } from "@/lib/wallet/types";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Art } from "../../ui/Art";
import { ArrowUpRight, Check, Wallet } from "../../ui/icons";
import { ConnectButton } from "../../chrome/ConnectButton";
import { Spinner } from "../../wallet/wallet-icons";
import { useLiveMarket } from "../data";
import { KeyRound, Landmark, ShieldCheck } from "../icons";
import { WalletChip } from "../parts";
import { AsideCaption, FormHead, PanelChip, StartShell } from "./StartShell";
import { WalletRows } from "./WalletRows";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** "Sign in" on the top bar / M2 footer: opens the wallet picker; connected → the address chip. */
function SignInLink({
  prompt,
  label = "Reconnect",
}: {
  prompt: string;
  label?: string;
}) {
  const wallet = useWallet();
  if (wallet.status === "connected" && wallet.account)
    return <WalletChip address={wallet.account.address} />;
  // A div, not a <p>: ConnectButton renders its wallet <dialog> (headings, lists) next to the button.
  return (
    <div className="flex items-center gap-1.5 text-[14px] leading-[17px]">
      <span className="text-ink-3">{prompt}</span>
      <ConnectButton
        look="link"
        label={label}
        connectedAs="none"
        className="font-medium"
      />
    </div>
  );
}

const TRUST = [
  { icon: ShieldCheck, text: "Self-custody. Your wallet signs every bet." },
  { icon: KeyRound, text: "We never see your seed phrase or keys." },
  { icon: Landmark, text: "Withdraw anytime from your Phoenix account." },
] as const;

/**
 * 03a Connect (I83Se / a5q6dX; mobile M2 ON4nE): connect a Solana wallet, tick the eligibility box
 * and "Connect wallet" signs the attestation message (GET → signMessage → POST /api/attest; a
 * wallet that already attested this version skips the signature). Restricted regions (geo) can't
 * connect for real bets and are pointed at the markets and the demo. User fix #3: no Google /
 * email ("Soon") options; a wallet is the one way in, and browsing never needs one.
 */
export function SignUpStep({ onDone }: { onDone: () => void }) {
  const wallet = useWallet();
  const geo = useGeo();
  // Only the live mark for the chip: no levels, so no quote polling on this screen.
  const sol = useLiveMarket("SOL", null);
  const checkId = useId();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState<null | "connect" | "check" | "sign">(null);
  const [error, setError] = useState<string | null>(null);
  const [attested, setAttested] = useState<boolean | null>(null);
  const pending = useRef(false);
  const walletList = useRef<HTMLDivElement>(null);
  const account = wallet.status === "connected" ? wallet.account : null;
  const connector = wallet.status === "connected" ? wallet.connector : null;

  // Already attested? (A returning wallet skips the signature.)
  useEffect(() => {
    if (!account) return;
    let off = false;
    walletApi.attestChallenge(account.address).then(
      (c) => {
        if (!off) setAttested(c.attested);
      },
      () => {
        if (!off) setAttested(null);
      },
    );
    return () => {
      off = true;
    };
  }, [account]);

  async function attest() {
    if (!account || !connector) return;
    const deps: FlowDeps = {
      api: walletApi,
      connector,
      wallet: account.address,
      now: Date.now,
      sleep,
    };
    setError(null);
    try {
      setBusy("check");
      const challenge = await attestationNeeded(deps);
      if (challenge) {
        setBusy("sign");
        await signAttestation(deps, challenge);
      }
      setBusy(null);
      onDone();
    } catch (err) {
      setBusy(null);
      setError(toFlowError(err, "attest").message);
    }
  }

  // "Create account" before a wallet was chosen: connect the first detected one, then attest
  // (deferred a tick so the state updates happen outside the effect body).
  useEffect(() => {
    if (!pending.current) return;
    const status = wallet.status;
    const message = wallet.error;
    if (status !== "connected" && status !== "error" && status !== "disconnected") return;
    pending.current = false;
    const id = window.setTimeout(() => {
      if (status === "connected") {
        void attest();
      } else {
        setBusy(null);
        if (message) setError(message);
      }
    }, 0);
    return () => window.clearTimeout(id);
    // attest reads the latest wallet state; it only needs to run when the status settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.status]);

  function create() {
    setError(null);
    if (geo.simulation) return;
    if (!agreed) {
      setError(
        "Tick the box to confirm you’re 18 or older and not in a restricted region.",
      );
      return;
    }
    if (account) return void attest();
    const first = wallet.connectors[0];
    if (!first) {
      setError(
        "No Solana wallet found in this browser. Install Solflare or Phantom (Get ↗ above), then reload this page.",
      );
      return;
    }
    pending.current = true;
    setBusy("connect");
    void wallet.connect(first);
  }

  // M2: tapping a wallet continues (connect → the one attestation signature) once the box is
  // ticked; without the tick it only connects, and the button below asks for the tick.
  function onPick(c: WalletConnector) {
    setError(null);
    if (!agreed || geo.simulation) return;
    if (wallet.status === "connected" && wallet.connector?.id === c.id) {
      void attest();
      return;
    }
    pending.current = true;
    setBusy("connect");
  }

  // M2 primary: the one path that works today. A detected wallet connects straight away (and, with the box
  // ticked, goes on to the signature); otherwise it brings the wallet list (install / open-in-app links) into view.
  function continueWithWallet() {
    setError(null);
    const first = wallet.connectors[0];
    if (first && wallet.status !== "connecting") {
      onPick(first);
      void wallet.connect(first);
      return;
    }
    const list = walletList.current;
    if (!list) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    list.querySelector<HTMLElement>("button, a[href]")?.focus({ preventScroll: true });
  }

  const label =
    busy === "connect"
      ? `Approve in ${wallet.connector?.name ?? "your wallet"}…`
      : busy === "check"
        ? "Checking…"
        : busy === "sign"
          ? `Sign in ${connector?.name ?? "your wallet"}…`
          : account
            ? "Continue"
            : "Connect wallet";

  const chip = (
    <PanelChip>
      SOL{sol.mark !== undefined ? ` ${fmtPrice(sol.mark, sol.tick)}` : ""} ·
      live price
    </PanelChip>
  );

  const form = (
    <>
      <div className="hidden lg:block">
        <FormHead
          title="Connect your wallet"
          sub="Your wallet is your account: no email, no password. It takes under a minute."
        />
      </div>
      <div className="flex flex-col gap-2.5 lg:hidden">
        <h1 className="font-display text-[36px] leading-[1.08] tracking-[-1.1px] text-ink">
          See the move
          <br />
          <span className="before-word">before</span> everyone else.
        </h1>
        <p className="t-body text-ink-2">
          Connect a Solana wallet in about 20 seconds. No email, no
          password.
        </p>
      </div>

      {/* Phones (M2): the black primary connects the first detected wallet; the rows below list the rest. */}
      {/* Once a wallet is connected (or connecting), the "Connect wallet" button further down takes over. */}
      {!account && !busy ? (
        <button
          type="button"
          onClick={continueWithWallet}
          className="flex h-[54px] w-full items-center justify-center gap-2.5 rounded-full bg-ink text-[16px] font-medium leading-[19px] text-on-ink transition-colors hover:bg-ink-2 lg:hidden"
        >
          <Wallet size={18} />
          Continue with a wallet
        </button>
      ) : null}

      <div className="flex items-center gap-[14px]">
        <span aria-hidden="true" className="h-px min-w-6 flex-1 bg-line-2" />
        <span className="text-center text-[12px] leading-[15px] text-ink-3 lg:font-medium lg:tracking-[0.01em]">
          <span className="lg:hidden">or pick your wallet</span>
          <span className="hidden lg:inline">Pick your wallet</span>
        </span>
        <span aria-hidden="true" className="h-px min-w-6 flex-1 bg-line-2" />
      </div>

      <div ref={walletList} className="scroll-mt-6">
        <WalletRows onPick={onPick} />
      </div>

      <div className="flex flex-col gap-4 pt-1">
        <label htmlFor={checkId} className="flex cursor-pointer gap-2.5">
          <input
            id={checkId}
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`mt-px inline-flex size-[22px] shrink-0 items-center justify-center rounded-[6px] border lg:size-[18px] lg:rounded-[5px] transition-colors peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
              agreed ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-card"
            }`}
          >
            {agreed ? <Check size={12} strokeWidth={2.25} /> : null}
          </span>
          <span className="flex flex-col gap-[3px] text-[13px] leading-4">
            <span className="leading-[1.5] text-ink-2 lg:leading-4 lg:text-ink">
              I&rsquo;m 18 or older and not in a restricted region.
              <span className="lg:hidden">
                {" "}
                My stake is the most I can lose.
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-1 text-ink-3">
              <span className="hidden lg:inline">I agree to the</span>
              <Link
                href="/terms"
                target="_blank"
                className="inline-flex items-center gap-1 font-medium text-ink hover:underline"
              >
                Terms &amp; risk disclosure{" "}
                <ArrowUpRight size={12} className="text-ink-3" />
              </Link>
            </span>
          </span>
        </label>

        {geo.simulation ? (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-btn border border-line bg-down-soft px-4 py-3 text-[13px] leading-[1.45] text-ink"
          >
            <span>
              Betting isn&rsquo;t available in your region
              {geo.country ? ` (${geo.country})` : ""}. You can still explore
              every market with live prices and quotes, or try the demo with
              demo money.
            </span>
            <div className="flex flex-wrap gap-2">
              <Link href="/markets" className="btn btn-paper">
                Explore markets
              </Link>
              <Link href="/markets?demo=1" className="btn btn-paper">
                Try demo
              </Link>
            </div>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-btn bg-down-soft px-4 py-2.5 text-[13px] leading-[1.45] text-ink"
          >
            {error}
          </p>
        ) : null}

        {/* Phones (M2): no button until a wallet is connected — tapping a wallet row continues. */}
        <button
          type="button"
          onClick={create}
          disabled={busy !== null || geo.simulation}
          className={`btn btn-primary h-[50px] w-full text-[15px] leading-[18px] ${account || busy ? "" : "max-lg:hidden"}`}
        >
          {busy ? <Spinner size={15} /> : null}
          {label}
        </button>
        {account ? (
          <p className="text-center text-[12px] leading-[15px] text-ink-3">
            {attested
              ? "This wallet already confirmed eligibility — no signature needed."
              : "One free signature (no transaction): it confirms the box above."}
          </p>
        ) : null}
      </div>
    </>
  );

  const aside = (
    <>
      <div className="h-[300px] w-full overflow-hidden rounded-float border border-line">
        <Art name="connect" alt="" className="size-full" />
      </div>
      <AsideCaption
        kicker="Step 1 — Connect once"
        text="Your wallet stays the key. Before asks for a signature on every bet — never for your seed phrase."
      />
      <p className="border-t border-line pt-[14px] text-[13px] leading-[1.45] text-ink-2">
        Just looking? You don&rsquo;t need a wallet to browse markets, and{" "}
        <Link href="/markets?demo=1" className="font-medium text-ink underline decoration-line-2 underline-offset-4 hover:decoration-ink">
          the demo
        </Link>{" "}
        lets you bet <span className="num">$100</span> of demo money on live prices.
      </p>
    </>
  );

  const strip = (
    <>
      <div className="mt-4 hidden gap-7 border-t border-line pt-4 lg:flex">
        <p className="w-[196px] shrink-0 font-display text-[17px] leading-[1.2] text-ink">
          Before never holds your funds
        </p>
        {TRUST.map(({ icon: Icon, text }) => (
          <p
            key={text}
            className="flex min-w-0 flex-1 gap-2.5 text-[13px] leading-[1.45] text-ink-2"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-ink-a1 text-ink-2"
            >
              <Icon size={15} />
            </span>
            {text}
          </p>
        ))}
      </div>
      <div className="mt-7 flex flex-col gap-3 border-t border-line pt-[18px] lg:hidden">
        <p className="font-display text-[19px] leading-[1.2] text-ink">
          Before never holds your funds
        </p>
        {TRUST.map(({ icon: Icon, text }) => (
          <p
            key={text}
            className="flex items-center gap-3 text-[13px] leading-[1.4] text-ink-2"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-ink-a1 text-ink-2"
            >
              <Icon size={15} />
            </span>
            {text}
          </p>
        ))}
        <div className="flex justify-center pt-4">
          <SignInLink prompt="Connected before?" />
        </div>
      </div>
    </>
  );

  return (
    <StartShell
      step={0}
      fill="signup.contourPanel"
      mobileFill="mSignup.contourHeader"
      chip={chip}
      caption={{
        text: "Two levels and a price. That’s every bet.",
        meta: "Fig. 1 — Contour field · Generative, live",
      }}
      topRight={<SignInLink prompt="Connected before?" />}
      onBack={() => window.history.length > 1 && window.history.back()}
      form={form}
      aside={aside}
      asideOnPhones={false}
      strip={strip}
    />
  );
}
