"use client";

import { useRef } from "react";
import { REAL_BETS } from "@/lib/session/real-bets";
import { useSession } from "@/lib/session/SessionProvider";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { AccountMenu } from "../wallet/AccountMenu";
import { WalletPicker } from "../wallet/WalletPicker";

/**
 * Wallet entry point (PLAN §5.2 F1). Disconnected: a button that opens the wallet picker
 * (wallet-standard wallets, Solflare first; "Open in Solflare / Phantom" deep links on phones).
 * Connected: the account pill with the Before balance and a menu (copy address, My bets,
 * disconnect), unless `connectedAs="none"` (e.g. the ticket, which shows its own bet button).
 * Real bets off (lib/session/real-bets.ts, user fix #10): the button opens the session gate instead,
 * which says real bets go live after the hackathon and offers the demo; no wallet is connected.
 */
export function ConnectButton({
  className = "",
  label = "Connect",
  connectedAs = "account",
  look = "primary",
}: {
  className?: string;
  label?: string;
  connectedAs?: "account" | "none";
  /** primary pill · paper pill · plain text link (header "Sign in"). */
  look?: "primary" | "paper" | "link";
}) {
  const wallet = useWallet();
  const session = useSession();
  const dialogRef = useRef<HTMLDialogElement>(null);

  if (wallet.status === "connected" && wallet.account) {
    return connectedAs === "account" ? <AccountMenu className={className} /> : null;
  }

  return (
    <>
      <button
        type="button"
        className={`${
          look === "link"
            ? "rounded-sm text-[14px] leading-[17px] text-ink hover:underline hover:underline-offset-4 disabled:opacity-50"
            : `btn ${look === "paper" ? "btn-paper" : "btn-primary"}`
        } ${className}`}
        onClick={() => (REAL_BETS ? dialogRef.current?.showModal() : void session.connectWallet())}
        aria-haspopup="dialog"
        disabled={wallet.status === "connecting"}
      >
        {wallet.status === "connecting" ? `Connecting${wallet.connector ? ` to ${wallet.connector.name}` : ""}…` : label}
      </button>
      {REAL_BETS ? <WalletPicker dialogRef={dialogRef} /> : null}
    </>
  );
}
