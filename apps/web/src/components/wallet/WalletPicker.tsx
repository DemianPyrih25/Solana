"use client";

import { useEffect, useId, type RefObject } from "react";
import { browseDeepLink, DEEP_LINK_WALLETS } from "@/lib/wallet/deeplinks";
import { KNOWN_WALLETS } from "@/lib/wallet/standard";
import { useCurrentUrl, usePlatform } from "@/lib/wallet/use-platform";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Close } from "../ui/icons";
import { ExternalLink, Spinner } from "./wallet-icons";

/**
 * The wallet picker sheet (PLAN §5.2 F1, §7.1). Lists every Solana wallet this browser exposes
 * through wallet-standard, Solflare first. Wallets we know but don't see: "Install" on desktop;
 * on phones, "Open in Solflare / Phantom" deep links that reopen this page in the wallet's browser.
 * Stays open while the wallet asks for approval, so a decline or a busy wallet is explained here.
 */
export function WalletPicker({ dialogRef }: { dialogRef: RefObject<HTMLDialogElement | null> }) {
  const wallet = useWallet();
  const platform = usePlatform();
  const url = useCurrentUrl();
  const mobile = platform !== "desktop";
  const detected = new Set(wallet.connectors.map((c) => c.id));
  const missing = KNOWN_WALLETS.filter((k) => !detected.has(k.id));
  const connectingId = wallet.status === "connecting" ? wallet.connector?.id : null;
  // Pages can mount more than one connect button (desktop header + mobile bar): keep ids unique.
  const titleId = useId();

  useEffect(() => {
    if (wallet.status === "connected") dialogRef.current?.close();
  }, [wallet.status, dialogRef]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="m-auto w-[min(92vw,420px)] rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-[#16161566] backdrop:backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === dialogRef.current) dialogRef.current.close();
      }}
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
        <div>
          <p className="label-mono">Before you bet</p>
          <h2 id={titleId} className="mt-1 font-display text-2xl tracking-tight">
            Connect a Solana wallet
          </h2>
        </div>
        <button
          type="button"
          className="inline-flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-ink-a1"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close"
        >
          <Close size={16} />
        </button>
      </div>

      <ul className="divider-y px-6 py-1">
        {wallet.connectors.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              className="flex w-full items-center gap-3 py-3.5 text-left text-[15px] disabled:opacity-60"
              disabled={wallet.status === "connecting"}
              onClick={() => void wallet.connect(c)}
            >
              <WalletIcon src={c.icon} name={c.name} />
              <span className="flex-1">{c.name}</span>
              {connectingId === c.id ? (
                <span className="flex items-center gap-1.5 text-[12px] text-ink-2">
                  <Spinner size={13} /> Approve in {c.name}
                </span>
              ) : (
                <span className="text-[12px] font-medium text-ink-3">Detected</span>
              )}
            </button>
          </li>
        ))}
        {mobile && url
          ? DEEP_LINK_WALLETS.filter((w) => !detected.has(w.id)).map((w) => (
              <li key={`open-${w.id}`}>
                <a href={browseDeepLink(w.id, url)} className="flex w-full items-center gap-3 py-3.5 text-[15px]">
                  <WalletIcon name={w.name} />
                  <span className="flex-1">Open in {w.name}</span>
                  <ExternalLink size={14} className="text-ink-3" />
                </a>
              </li>
            ))
          : null}
        {missing
          .filter((k) => !(mobile && DEEP_LINK_WALLETS.some((d) => d.id === k.id)))
          .map((k) => (
            <li key={`install-${k.id}`}>
              <a href={k.installUrl} target="_blank" rel="noreferrer" className="flex w-full items-center gap-3 py-3.5 text-[15px] text-ink-2">
                <WalletIcon name={k.name} />
                <span className="flex-1">{k.name}</span>
                <span className="flex items-center gap-1 text-[12px] font-medium text-ink-3">
                  Install <ExternalLink size={12} />
                </span>
              </a>
            </li>
          ))}
      </ul>

      <div className="border-t border-line px-6 py-5">
        {wallet.status === "error" && wallet.error ? (
          <p role="alert" className="mb-3 rounded-lg bg-down-soft px-3 py-2.5 text-[13px] text-ink">
            {wallet.error}
          </p>
        ) : null}
        <p className="text-[13px] leading-relaxed text-ink-2">
          {wallet.connectors.length === 0 && !mobile
            ? "No Solana wallet found in this browser. Install Solflare or Phantom, then reload this page. You can still price any bet without one."
            : mobile && wallet.connectors.length === 0
              ? "On a phone, open Before inside your wallet's browser to connect."
              : "Connecting only shares your public address. Every bet asks your wallet to sign, and you see exactly what it does first."}
        </p>
      </div>
    </dialog>
  );
}

function WalletIcon({ src, name }: { src?: string | undefined; name: string }) {
  if (src) {
    // Wallet-provided data: URL icon; next/image adds nothing for inline data.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={28} height={28} className="size-7 rounded-lg" />;
  }
  return (
    <span aria-hidden="true" className="inline-flex size-7 items-center justify-center rounded-lg bg-ink-a1 font-mono text-[12px] text-ink-2">
      {name.slice(0, 1)}
    </span>
  );
}
