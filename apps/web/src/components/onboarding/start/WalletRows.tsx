"use client";

import { useRef, useSyncExternalStore } from "react";
import { browseDeepLink, DEEP_LINK_WALLETS } from "@/lib/wallet/deeplinks";
import { KNOWN_WALLETS } from "@/lib/wallet/standard";
import type { WalletConnector } from "@/lib/wallet/types";
import { useCurrentUrl, usePlatform } from "@/lib/wallet/use-platform";
import { useWallet } from "@/lib/wallet/WalletProvider";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Wallet as WalletIcon,
} from "../../ui/icons";
import { Spinner } from "../../wallet/wallet-icons";
import { WalletPicker } from "../../wallet/WalletPicker";
import { ChevronRight } from "../icons";
import { WalletMark } from "../parts";

/**
 * 03a / M2 "Wallet List": Solflare (recommended), Phantom, Backpack and "Other Solana wallets",
 * from what wallet-standard detects in this browser. Detected rows connect on click (badge
 * "Installed", "Connect →" on hover); missing ones link to the install page ("Get ↗") or, on a
 * phone, open this page inside the wallet's browser. "Other Solana wallets" opens the full picker.
 */
export function WalletRows({
  onPick,
}: {
  onPick?: (c: WalletConnector) => void;
}) {
  const wallet = useWallet();
  const platform = usePlatform();
  const url = useCurrentUrl();
  const framedPhone = useDevPhoneFrame();
  const mobile = platform !== "desktop" || framedPhone;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const byId = new Map(wallet.connectors.map((c) => [c.id, c]));
  const others = wallet.connectors.filter(
    (c) => !KNOWN_WALLETS.some((k) => k.id === c.id),
  );

  // The detected wallet to suggest: highlighted with "Connect →" showing (03a draws Phantom so).
  const primaryId = KNOWN_WALLETS.find((k) => byId.has(k.id))?.id ?? null;

  const connect = (c: WalletConnector) => {
    onPick?.(c);
    if (wallet.status === "connected" && wallet.connector?.id === c.id) return;
    void wallet.connect(c);
  };

  return (
    <>
      <ul
        className="flex flex-col overflow-hidden rounded-[14px] border border-line bg-card lg:rounded-btn"
        aria-label="Solana wallets"
      >
        {KNOWN_WALLETS.map((k, i) => {
          const c = byId.get(k.id);
          const connected =
            wallet.status === "connected" && wallet.connector?.id === k.id;
          const connecting =
            wallet.status === "connecting" && wallet.connector?.id === k.id;
          const deep =
            mobile && url
              ? DEEP_LINK_WALLETS.find((d) => d.id === k.id)
              : undefined;
          const sub = c
            ? mobile
              ? `Installed on this phone`
              : "Detected in this browser"
            : deep
              ? `Opens the ${k.name} app`
              : "Not installed";
          const badge =
            k.id === "solflare" ? (
              <span className="rounded-full bg-up-soft px-2 py-[3px] text-[12px] font-medium leading-[15px] tracking-[0.01em] text-up-text">
                Recommended
              </span>
            ) : c ? (
              <span className="inline-flex items-center gap-[5px] rounded-full bg-ink-a1 px-2 py-[3px] text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
                <span
                  aria-hidden="true"
                  className="size-[5px] rounded-full bg-up"
                />
                Installed
              </span>
            ) : null;
          const primary =
            k.id === primaryId && wallet.status !== "connected";
          const rowCls = `group flex h-[58px] w-full items-center gap-3 px-[14px] text-left transition-colors hover:bg-ink-a1 focus-visible:bg-ink-a1 lg:h-14 ${i > 0 ? "border-t border-line" : ""} ${primary ? "bg-ink-a1" : ""}`;
          const body = (
            <>
              <WalletMark name={k.name} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-medium leading-[18px] text-ink lg:text-[14px] lg:leading-[17px]">
                  {k.name}
                </span>
                <span className="truncate text-[12px] leading-[15px] text-ink-3">
                  {connecting
                    ? `Approve in ${k.name}…`
                    : connected
                      ? "Connected"
                      : sub}
                </span>
              </span>
            </>
          );
          if (c) {
            return (
              <li key={k.id}>
                <button
                  type="button"
                  className={rowCls}
                  onClick={() => connect(c)}
                  disabled={wallet.status === "connecting"}
                  aria-label={`Connect ${k.name}`}
                >
                  {body}
                  {connected ? (
                    <span className="flex items-center gap-1 text-[13px] font-medium leading-4 text-up">
                      <Check size={14} /> Connected
                    </span>
                  ) : connecting ? (
                    <Spinner size={14} className="text-ink-2" />
                  ) : (
                    <>
                      {badge}
                      <span
                        className={`${primary ? "flex" : "hidden group-hover:flex group-focus-visible:flex"} items-center gap-1 text-[13px] font-medium leading-4 text-ink`}
                      >
                        <span className="max-sm:sr-only">Connect</span>{" "}
                        <ArrowRight size={14} />
                      </span>
                      {primary ? null : (
                        <ChevronRight
                          size={16}
                          className="text-ink-3 group-hover:hidden group-focus-visible:hidden"
                        />
                      )}
                    </>
                  )}
                </button>
              </li>
            );
          }
          return (
            <li key={k.id}>
              <a
                href={deep ? browseDeepLink(deep.id, url ?? "") : k.installUrl}
                target={deep ? undefined : "_blank"}
                rel="noreferrer"
                className={rowCls}
              >
                {body}
                {k.id === "solflare" ? badge : null}
                {deep ? (
                  <ChevronRight size={16} className="text-ink-3" />
                ) : (
                  <span className="flex items-center gap-1 text-[13px] leading-4 text-ink-2">
                    Get <ArrowUpRight size={14} />
                  </span>
                )}
              </a>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className="group flex h-[58px] w-full items-center gap-3 border-t lg:h-14 border-line px-[14px] text-left transition-colors hover:bg-ink-a1"
            onClick={() => dialogRef.current?.showModal()}
            aria-haspopup="dialog"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-[30px] shrink-0 items-center justify-center rounded-md bg-line text-ink-2"
            >
              <WalletIcon size={15} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="text-[15px] font-medium leading-[18px] text-ink lg:text-[14px] lg:leading-[17px]">
                Other Solana wallets
              </span>
              <span className="truncate text-[12px] leading-[15px] text-ink-3">
                {others.length
                  ? `${others.map((o) => o.name).join(", ")} detected`
                  : mobile
                    ? "Via Mobile Wallet Adapter"
                    : "Ledger, Coinbase Wallet, Trust and more"}
              </span>
            </span>
            <ChevronRight size={16} className="text-ink-3" />
          </button>
        </li>
      </ul>
      <WalletPicker dialogRef={dialogRef} />
    </>
  );
}

const noSubscribe = () => () => undefined;

/**
 * Development only: a page inside /dev/viewport's phone-sized iframe (≤ 600 px) is treated as a
 * phone, so the M2 rows ("Opens the Solflare app", Mobile Wallet Adapter) can be checked on a
 * desktop. Always false in production.
 */
function useDevPhoneFrame(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () =>
      process.env.NODE_ENV !== "production" &&
      window.self !== window.top &&
      window.innerWidth <= 600,
    () => false,
  );
}
