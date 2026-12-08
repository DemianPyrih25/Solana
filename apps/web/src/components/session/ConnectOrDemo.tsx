"use client";

import { useId, type ReactNode } from "react";
import { DEMO_START_BALANCE } from "@/lib/demo/model";
import { useSession } from "@/lib/session/SessionProvider";
import { Wallet } from "../ui/icons";
import { Nums } from "../ui/Nums";

/**
 * Empty-state panel for screens that need a session (My bets, Profile) when there is none
 * (user fix #4): a title, one line, "Connect wallet" and "Try demo". Restricted regions see the
 * demo action only, with a short note.
 *
 *   <ConnectOrDemo title="Your bets live here" body="Connect a wallet to see real bets, or try the demo with $100 of demo money." />
 */
export function ConnectOrDemo({
  title,
  body,
  className = "",
  children,
}: {
  title: string;
  /** One line under the title. Default explains both paths. */
  body?: string;
  className?: string;
  /** Optional extra content under the buttons (e.g. live suggestions). */
  children?: ReactNode;
}) {
  const session = useSession();
  const titleId = useId();
  const line = body ?? `Connect a wallet for real bets, or try the demo with $${DEMO_START_BALANCE} of demo money on live prices.`;
  return (
    <section className={`card flex flex-col items-start gap-4 p-6 md:p-8 ${className}`} aria-labelledby={titleId}>
      <span aria-hidden="true" className="inline-flex size-10 items-center justify-center rounded-full bg-ink-a1 text-ink-2">
        <Wallet size={18} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 id={titleId} className="font-display text-[28px] leading-[1.15] tracking-[-0.4px] text-ink">
          {title}
        </h2>
        <p className="t-body max-w-[52ch] text-ink-2">
          <Nums>{line}</Nums>
        </p>
        {!session.realAvailable ? <p className="t-small text-ink-3">Real bets aren&apos;t available in your region.</p> : null}
      </div>
      <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
        {session.realAvailable ? (
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void session.connectWallet()}>
            Connect wallet
          </button>
        ) : null}
        <button type="button" className={`btn ${session.realAvailable ? "btn-paper" : "btn-primary"} btn-lg`} onClick={() => void session.startDemo()}>
          Try demo
        </button>
      </div>
      {children}
    </section>
  );
}
