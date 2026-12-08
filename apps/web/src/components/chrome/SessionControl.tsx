"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { DEMO_START_BALANCE } from "@/lib/demo/model";
import { useDemoBets } from "@/lib/demo/use-demo";
import { usd } from "@/lib/format";
import { useSession } from "@/lib/session/SessionProvider";
import { REAL_BETS } from "@/lib/session/real-bets";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { ArrowRight, ChevronDown, RotateCcw, Wallet } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { AccountMenu } from "../wallet/AccountMenu";
import { Power } from "../wallet/wallet-icons";

/**
 * The header's session slot (user fix #4: "wallet/demo status + Connect"), the same on every page:
 *  - no session → "Connect wallet" (opens the gate in connect mode: 18+/region box → wallet →
 *    eligibility signature; restricted regions get the demo only);
 *  - wallet → the account pill (AccountMenu);
 *  - demo → the demo pill (demo balance, menu: connect for real bets, reset, exit).
 * While the session is still resolving (hydration, a saved wallet reconnecting) it holds the
 * space with a quiet placeholder, so "Connect wallet" never flashes for a connected user.
 */
export function SessionControl({ className = "", block = false }: { className?: string; /** Full-width (phone menu sheet). */ block?: boolean }) {
  const session = useSession();
  const wallet = useWallet();

  if (!session.ready) {
    return <span aria-hidden="true" className={`inline-block h-[38px] rounded-full bg-ink-a1 ${block ? "w-full" : "w-[132px]"} ${className}`} />;
  }
  if (session.kind === "wallet") return <AccountMenu look="shell" className={className} />;
  if (session.kind === "demo") return <DemoMenu className={className} block={block} />;
  const connecting = wallet.status === "connecting";
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      disabled={connecting}
      onClick={() => void session.connectWallet()}
      className={`btn btn-primary ${block ? "btn-xl w-full" : "btn-compact"} ${className}`}
    >
      {connecting ? `Connecting${wallet.connector ? ` to ${wallet.connector.name}` : ""}…` : "Connect wallet"}
    </button>
  );
}

/** Demo pill + menu: same shape as the wallet pill (AccountMenu "shell"), clearly marked "Demo". */
function DemoMenu({ className = "", block }: { className?: string; block: boolean }) {
  const session = useSession();
  const { summary } = useDemoBets();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const balance = session.balance;
  const balanceText = balance !== null ? usd(balance) : "…";
  const item = "flex w-full items-center justify-between rounded-lg px-2.5 py-2.5 text-left text-[14px] hover:bg-ink-a1";

  return (
    <div ref={root} className={`relative inline-flex ${block ? "w-full" : ""}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Demo mode, demo balance ${balanceText}. Open demo menu.`}
        className={`inline-flex h-[38px] items-center gap-2.5 rounded-full border border-line bg-card py-[5px] pl-[5px] pr-3.5 transition-colors hover:bg-raised ${block ? "w-full" : ""} ${className}`}
      >
        <span aria-hidden="true" className="inline-flex size-7 items-center justify-center rounded-full bg-ink-a1 text-ink-2">
          <Wallet size={14} />
        </span>
        <span className="num text-[14px] font-medium leading-[17px] text-ink">{balanceText}</span>
        <span aria-hidden="true" className="h-3.5 w-px bg-line-2" />
        <span className="text-[13px] font-medium leading-4 text-ink-2">Demo</span>
        <ChevronDown size={14} className={`text-ink-3 transition-transform duration-200 ${block ? "ml-auto" : ""} ${open ? "rotate-180" : ""}`} />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          className={`sheet-in absolute right-0 z-50 w-[min(88vw,320px)] overflow-hidden rounded-[14px] border border-line bg-card text-ink shadow-popover ${
            block ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+8px)]"
          }`}
        >
          <div className="border-b border-line px-4 py-3.5">
            <p className="label-mono">Demo mode · no real money</p>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-[13px] text-ink-2">Demo balance</span>
              <span className="t-kpi">{balanceText}</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-normal text-ink-3">
              <Nums>
                {summary && summary.open > 0
                  ? `${usd(summary.inBets)} in ${summary.open} open demo ${summary.open === 1 ? "bet" : "bets"}. `
                  : ""}
              </Nums>
              Live Phoenix prices; bets stay on this device and never go on-chain.
            </p>
          </div>
          <div className="flex flex-col p-1.5">
            {session.realAvailable ? (
              <button
                type="button"
                role="menuitem"
                className={`${item} font-medium`}
                onClick={() => {
                  setOpen(false);
                  void session.connectWallet();
                }}
              >
                {REAL_BETS ? "Connect wallet for real bets" : "Real bets coming soon"} <ArrowRight size={14} className="text-ink-3" />
              </button>
            ) : null}
            <Link role="menuitem" href="/bets" onClick={() => setOpen(false)} className={item}>
              My demo bets <ArrowRight size={14} className="text-ink-3" />
            </Link>
            <button
              type="button"
              role="menuitem"
              className={`${item} text-ink-2 hover:text-ink`}
              onClick={() => {
                setOpen(false);
                session.resetDemo();
              }}
            >
              Reset to ${DEMO_START_BALANCE} <RotateCcw size={14} className="text-ink-3" />
            </button>
            <button
              type="button"
              role="menuitem"
              className={`${item} text-ink-2 hover:text-ink`}
              onClick={() => {
                setOpen(false);
                session.endDemo();
              }}
            >
              Exit demo <Power size={14} className="text-ink-3" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
