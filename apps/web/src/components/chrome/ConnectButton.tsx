"use client";

import { useRef } from "react";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { AccountMenu } from "../wallet/AccountMenu";
import { WalletPicker } from "../wallet/WalletPicker";

/**
 * Wallet entry point (PLAN §5.2 F1). Disconnected: a button that opens the wallet picker
 * (wallet-standard wallets, Solflare first; "Open in Solflare / Phantom" deep links on phones).
 * Connected: the account pill with the Before balance and a menu (copy address, My bets,
 * disconnect), unless `connectedAs="none"` (e.g. the ticket, which shows its own bet button).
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
        onClick={() => dialogRef.current?.showModal()}
        aria-haspopup="dialog"
        disabled={wallet.status === "connecting"}
      >
        {wallet.status === "connecting" ? `Connecting${wallet.connector ? ` to ${wallet.connector.name}` : ""}…` : label}
      </button>
      <WalletPicker dialogRef={dialogRef} />
    </>
  );
}
