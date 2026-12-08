"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { shortAddress, usd } from "@/lib/format";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { ArrowRight, ChevronDown, Wallet } from "../ui/icons";
import { Nums } from "../ui/Nums";
import { Copy, Power } from "./wallet-icons";

/**
 * Connected state in the header: address + Before balance (GET /api/me/balance, PLAN §5.2 F9),
 * and a small menu with the full address, where the money is, My bets and Disconnect.
 */
export function AccountMenu({ className = "", look = "shell" }: { className?: string; look?: "shell" | "pills" }) {
  const wallet = useWallet();
  const address = wallet.account?.address ?? null;
  const balance = useBalance(address);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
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

  if (!address) return null;
  const bal = balance.data;
  const balanceText = bal ? usd(bal.balance) : balance.loading ? "…" : null;

  return (
    <div ref={root} className={`relative inline-flex ${className.includes("w-full") ? "w-full" : ""}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={menuId}
        className={
          look === "pills"
            ? `inline-flex h-[38px] items-center gap-2.5 rounded-full border bg-card py-[7px] pl-3.5 pr-2 transition-colors hover:bg-raised ${open ? "border-ink" : "border-line"} ${className}`
            : `inline-flex h-[38px] items-center gap-2.5 rounded-full border border-line bg-card py-[5px] pl-[5px] pr-3.5 transition-colors hover:bg-raised ${className}`
        }
        aria-label={`Wallet ${address}${balanceText ? `, Before balance ${balanceText}` : ""}. Open account menu.`}
      >
        {look === "pills" ? (
          <>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-up" />
            {balanceText ? <span className="num text-[14px] font-medium leading-[17px] text-ink">{balanceText}</span> : null}
            {balanceText ? <span aria-hidden="true" className="h-3.5 w-px bg-line-2" /> : null}
            <span className="t-mono-sm hidden text-ink-2 sm:inline">{shortAddress(address)}</span>
            <span aria-hidden="true" className="inline-flex size-6 items-center justify-center rounded-full bg-night text-on-night">
              <Wallet size={12} />
            </span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="inline-flex size-7 items-center justify-center overflow-hidden rounded-full bg-ink text-on-ink">
              {wallet.connector?.icon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={wallet.connector.icon} alt="" width={16} height={16} className="size-4" />
              ) : (
                <Wallet size={14} />
              )}
            </span>
            {balanceText ? <span className="num text-[14px] font-medium leading-[17px] text-ink">{balanceText}</span> : null}
            {balanceText ? <span aria-hidden="true" className="h-3.5 w-px bg-line-2" /> : null}
            <span className="t-mono-sm hidden text-ink-2 sm:inline">{shortAddress(address)}</span>
            <ChevronDown size={14} className={`text-ink-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
          </>
        )}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          className="sheet-in absolute right-0 top-[calc(100%+8px)] z-50 w-[min(88vw,320px)] overflow-hidden rounded-[14px] border border-line bg-card text-ink shadow-popover"
        >
          <div className="border-b border-line px-4 py-3.5">
            <p className="label-mono">Connected{wallet.connector ? ` · ${wallet.connector.name}` : ""}</p>
            <button
              type="button"
              role="menuitem"
              className="mt-1.5 flex w-full items-center justify-between gap-2 text-left font-mono text-[12px] text-ink-2 hover:text-ink"
              onClick={() => {
                void navigator.clipboard?.writeText(address).then(() => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1400);
                });
              }}
            >
              <span className="truncate">{shortAddress(address, 6, 6)}</span>
              <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-3">
                <Copy size={12} /> {copied ? "copied" : "copy"}
              </span>
            </button>
          </div>
          <div className="border-b border-line px-4 py-3.5">
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] text-ink-2">Before balance</span>
              <span className="t-kpi">{bal ? usd(bal.balance) : balance.error ? "—" : "…"}</span>
            </div>
            {bal && bal.idleTotal > 0 ? (
              <p className="mt-1.5 text-[12px] text-ink-2">
                <span className="num">{usd(bal.idleTotal)}</span> from settled bets is ready to collect.
              </p>
            ) : null}
            <p className="mt-1.5 text-[12px] leading-normal text-ink-3">
              <Nums>
                {bal?.whereIsMyMoney ?? (balance.error ? "Balance unavailable right now." : "Your winnings and returned stakes land here, on Phoenix.")}
                {bal ? ` Withdrawing to your wallet costs ${usd(bal.withdrawFeeUsd)}.` : ""}
              </Nums>
            </p>
          </div>
          <div className="flex flex-col p-1.5">
            <Link role="menuitem" href="/bets" onClick={() => setOpen(false)} className="flex items-center justify-between rounded-lg px-2.5 py-2.5 text-[14px] hover:bg-ink-a1">
              My bets <ArrowRight size={14} className="text-ink-3" />
            </Link>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void wallet.disconnect();
              }}
              className="flex items-center justify-between rounded-lg px-2.5 py-2.5 text-left text-[14px] text-ink-2 hover:bg-ink-a1 hover:text-ink"
            >
              Disconnect <Power size={14} className="text-ink-3" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
