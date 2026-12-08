"use client";

import { useState, type ReactNode } from "react";
import { GET_USDC_URL, SWAP_SOL_USDC_URL } from "@/lib/bet-flow/errors";
import { level, shortAddress, usd, usdShort } from "@/lib/format";
import { useBalance } from "@/lib/wallet/use-balance";
import { useWallet } from "@/lib/wallet/WalletProvider";
import { Art } from "../../ui/Art";
import { Nums } from "../../ui/Nums";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  TextArrow,
  Wallet as WalletIcon,
} from "../../ui/icons";
import { EXAMPLE_STAKE, useLiveMarket } from "../data";
import { ArrowDownToLine, Copy, CreditCard } from "../icons";
import { PendingValue, WalletChip } from "../parts";
import { FormHead, PanelChip, StartShell } from "./StartShell";

const PRESETS = [25, 50, 100] as const;
type Method = "wallet" | "card" | "transfer";

function DetailRow({
  label,
  children,
  first = false,
}: {
  label: ReactNode;
  children: ReactNode;
  first?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 border-b border-line py-3 ${first ? "border-t" : ""}`}
    >
      <span className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[13.5px] leading-4 text-ink-2">
        {label}
      </span>
      <span className="flex items-center gap-2 text-right">{children}</span>
    </div>
  );
}

/**
 * 03c Add funds (fFRAp / q31yz). Before never moves money on its own: bets are funded from the
 * wallet in the bet's own signature (the shortfall moves USDC from the wallet into the Before
 * balance — the Phoenix account — together with the order). So this step shows the live Before
 * balance (GET /api/me/balance), lets you plan an amount, and says exactly how USDC gets there:
 * from the wallet at your first bet, bought with a card in the wallet app, or sent to your address.
 */
export function FundStep({
  onBack,
  onDone,
}: {
  onBack: () => void;
  onDone: (planned: number | null) => void;
}) {
  const wallet = useWallet();
  const address = wallet.account?.address ?? null;
  const name = wallet.connector?.name ?? "your wallet";
  const balance = useBalance(address);
  const sol = useLiveMarket("SOL");
  const [method, setMethod] = useState<Method>("wallet");
  const [amount, setAmount] = useState<number>(50);
  const [custom, setCustom] = useState(false);
  const [copied, setCopied] = useState(false);
  const bal = balance.data?.balance;
  const registered = balance.data?.registered;
  const whole = Math.floor(amount);
  const cents = (amount - whole).toFixed(2).slice(1);
  const lv = sol.levels;
  const q = sol.quote;

  const tabs: [Method, string, typeof WalletIcon][] = [
    ["wallet", "From wallet", WalletIcon],
    ["card", "Buy with card", CreditCard],
    ["transfer", "Transfer", ArrowDownToLine],
  ];

  const planned = Number.isFinite(amount) && amount > 0 ? amount : null;
  const ctaLabel = planned ? `Continue with ${usdShort(planned)}` : "Continue";
  const finish = () => onDone(planned);

  const copy = async () => {
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: the address is visible to copy by hand */
    }
  };

  const form = (
    <>
      <FormHead
        title="Add funds"
        sub="Add USDC to place your first bet. Withdraw anytime."
      />

      <div
        role="tablist"
        aria-label="How to fund"
        className="flex gap-1 rounded-full bg-line p-1"
      >
        {tabs.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={method === id}
            onClick={() => setMethod(id)}
            className={`flex h-9 flex-1 items-center justify-center gap-[7px] whitespace-nowrap rounded-full text-[13px] font-medium leading-4 transition-colors ${
              method === id
                ? "bg-card text-ink shadow-segment"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            <Icon size={14} className="max-[379px]:hidden" />
            {label}
          </button>
        ))}
      </div>

      {method === "wallet" ? (
        <div className="flex flex-col gap-4 rounded-card border border-line bg-card px-5 pb-4 pt-[18px]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-2">
              <span className="text-[13px] leading-4 text-ink-3">
                Amount
              </span>
              {custom ? (
                <label className="num flex items-end text-[52px] leading-[0.95] tracking-[-2px] text-ink sm:text-[60px]">
                  $
                  <input
                    autoFocus
                    inputMode="decimal"
                    value={Number.isFinite(amount) ? String(amount) : ""}
                    onChange={(e) => {
                      const v = Number(e.target.value.replace(/[^0-9.]/g, ""));
                      setAmount(Number.isFinite(v) ? Math.min(100_000, v) : 0);
                    }}
                    aria-label="Custom amount in USDC"
                    className="w-[4.5ch] bg-transparent outline-none"
                  />
                </label>
              ) : (
                <span className="num text-[52px] leading-[0.95] tracking-[-2px] text-ink sm:text-[60px]">
                  ${whole.toLocaleString("en-US")}
                  <span className="text-ink-3">{cents}</span>
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-[7px] rounded-full border border-line-2 px-2.5 py-1.5">
              <span
                aria-hidden="true"
                className="inline-flex size-[18px] items-center justify-center rounded-full bg-ink font-display text-[11px] text-on-ink"
              >
                $
              </span>
              <span className="text-[13px] font-semibold leading-4 text-ink">
                USDC
              </span>
              <span aria-hidden="true" className="h-3 w-px bg-line-2" />
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-up"
              />
              <span className="text-[13px] leading-4 text-ink-2">
                Solana
              </span>
            </span>
          </div>
          <div className="flex gap-2" role="radiogroup" aria-label="Amount">
            {PRESETS.map((p) => {
              const on = !custom && amount === p;
              return (
                <button
                  key={p}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setCustom(false);
                    setAmount(p);
                  }}
                  className={`num h-[38px] flex-1 rounded-full text-[14px] font-medium !leading-4 transition-colors ${
                    on
                      ? "bg-ink text-on-ink"
                      : "text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"
                  }`}
                >
                  ${p}
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={custom}
              onClick={() => setCustom(true)}
              className={`h-[38px] flex-1 rounded-full text-[13px] font-medium leading-4 transition-colors ${
                custom
                  ? "bg-ink text-on-ink"
                  : "text-ink shadow-[inset_0_0_0_1px_var(--c-line-2)] hover:bg-ink-a1"
              }`}
            >
              Custom
            </button>
          </div>
          {/* Wraps on narrow phones: nothing here may push the card (or the page) sideways. */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-4 text-ink-3">
              <WalletIcon size={14} />
              Before balance
              <span className="text-[12px] font-medium !leading-[15px] tracking-[0.01em] text-ink-2">
                {bal !== undefined ? (
                  <>
                    <span className="num">{bal.toFixed(2)}</span> USDC
                  </>
                ) : !address ? (
                  <span className="font-normal text-ink-3">Connect to see</span>
                ) : balance.error ? (
                  <span className="font-normal text-ink-3">
                    Unavailable · retrying
                  </span>
                ) : (
                  <PendingValue status="loading" width={64} />
                )}
              </span>
            </span>
            <a
              href={SWAP_SOL_USDC_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[13px] font-medium leading-4 text-ink-2 hover:text-ink"
            >
              Swap SOL <TextArrow /> USDC <ArrowUpRight size={12} />
            </a>
          </div>
        </div>
      ) : method === "card" ? (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-card px-5 py-[18px] text-[13.5px] leading-[1.5] text-ink-2">
          <p className="text-[15px] font-medium leading-[18px] text-ink">
            Buy USDC in {name}
          </p>
          <p>
            Solflare and Phantom sell USDC on Solana by card or bank transfer
            right inside the wallet (look for &ldquo;Buy&rdquo;). Pick USDC on
            the Solana network and it lands in the wallet you just connected.
          </p>
          <p>
            Keep about 0.01 SOL there too: Solana network fees are paid in SOL.
          </p>
          <a
            href={GET_USDC_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 self-start text-[13px] font-medium text-ink hover:underline"
          >
            How to fund a Solana wallet <ArrowUpRight size={12} />
          </a>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-card px-5 py-[18px] text-[13.5px] leading-[1.5] text-ink-2">
          <p className="text-[15px] font-medium leading-[18px] text-ink">
            Send USDC on Solana to your wallet
          </p>
          <p>
            From an exchange or another wallet, withdraw USDC on the{" "}
            <strong className="font-medium text-ink">Solana</strong> network to
            this address:
          </p>
          <div className="flex items-center gap-2 rounded-field border border-line-2 bg-canvas px-3 py-2.5">
            <code className="min-w-0 flex-1 break-all font-mono text-[12px] leading-4 text-ink">
              {address ?? "Connect a wallet to see your address"}
            </code>
            <button
              type="button"
              onClick={copy}
              className="btn btn-paper btn-sm shrink-0"
              aria-live="polite"
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-[13px] text-ink-3">
            Only send USDC on Solana. Other networks or tokens can&rsquo;t be
            recovered.
          </p>
        </div>
      )}

      <div className="flex flex-col">
        <DetailRow label="From" first>
          {address ? (
            <span className="text-[14px] font-medium leading-[17px] text-ink">
              {name} · {shortAddress(address, 4, 4)}
            </span>
          ) : (
            <span className="text-[13px] leading-4 text-ink-3">
              Your wallet, once connected
            </span>
          )}
        </DetailRow>
        <DetailRow label="Network fee">
          <span className="num text-[13px] !leading-4 text-ink">&lt;$0.01</span>
          <span className="text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
            Paid in SOL
          </span>
        </DetailRow>
        <DetailRow
          label={
            <>
              Phoenix account rent
              <span className="rounded-full bg-ink-a1 px-[7px] py-0.5 text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-2">
                One-time
              </span>
            </>
          }
        >
          {registered ? (
            <span className="text-[13px] leading-4 text-ink">
              Already paid · account open
            </span>
          ) : (
            <span
              className="text-[13px] leading-4 text-ink"
              title="A small SOL deposit Solana requires to open the account. The exact amount is shown before you sign."
            >
              Paid in SOL with your first bet
            </span>
          )}
        </DetailRow>
        <DetailRow label="Balance after deposit">
          {bal !== undefined ? (
            <>
              <span className="num text-[14px] !leading-[17px] text-ink-3">
                {usd(bal)}
              </span>
              <ArrowRight size={13} className="text-ink-3" />
              <span className="num text-[20px] leading-none text-ink">
                {usd(bal + (Number.isFinite(amount) ? amount : 0))}
              </span>
            </>
          ) : !address ? (
            <span className="text-[13px] leading-4 text-ink-3">
              Connect to see your balance
            </span>
          ) : balance.error ? (
            <span className="text-[13px] leading-4 text-ink-3">
              Unavailable · retrying
            </span>
          ) : (
            <PendingValue status="loading" width={110} />
          )}
        </DetailRow>
        <p className="pt-2.5 text-[12px] leading-[1.45] text-ink-3">
          Nothing moves now. When you sign a bet, only the USDC it needs moves
          from your wallet into your Before balance, in the same signature.
        </p>
      </div>

      {/* Phones: the main action full width, Back and "later" on one row under it. */}
      <div className="flex flex-col gap-2 sm:hidden">
        <button
          type="button"
          onClick={finish}
          className="btn btn-primary w-full py-[14px] text-[15px] leading-[18px]"
        >
          <span>
            <Nums>{ctaLabel}</Nums>
          </span>
        </button>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 items-center gap-1.5 rounded-sm text-[15px] font-medium leading-[18px] text-ink-2 hover:text-ink"
          >
            <ArrowLeft size={15} /> Back
          </button>
          <button
            type="button"
            onClick={() => onDone(null)}
            className="h-11 rounded-sm text-[14px] leading-[17px] text-ink-3 hover:text-ink"
          >
            I&rsquo;ll do this later
          </button>
        </div>
      </div>
      <div className="hidden items-center justify-between gap-4 sm:flex">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1.5 rounded-sm text-[15px] font-medium leading-[18px] text-ink-2 hover:text-ink"
        >
          <ArrowLeft size={15} /> Back
        </button>
        <div className="flex items-center gap-[22px]">
          <button
            type="button"
            onClick={() => onDone(null)}
            className="whitespace-nowrap rounded-sm text-[14px] leading-[17px] text-ink-3 hover:text-ink"
          >
            I&rsquo;ll do this later
          </button>
          <button
            type="button"
            onClick={finish}
            className="btn btn-primary px-8 py-[14px] text-[15px] leading-[18px]"
          >
            <span>
              <Nums>{ctaLabel}</Nums>
            </span>
          </button>
        </div>
      </div>
    </>
  );

  const steps = [
    {
      title: `Approve in ${name}`,
      desc: `One signature places the bet and moves the USDC it needs. Nothing leaves without it.`,
    },
    {
      title: "Lands in ~2 seconds",
      desc: "Funds settle into your Phoenix account on Solana.",
    },
    {
      title: "Place your first bet",
      desc:
        lv && q
          ? `${usdShort(EXAMPLE_STAKE)} on SOL ${level(lv.upper)} before ${level(lv.lower)} pays ${usd(q.outcomes.getBackIfTarget)} back.`
          : "Pick a target and a floor on any market.",
    },
  ];

  const aside = (
    <>
      <div className="h-[200px] w-full overflow-hidden rounded-float border border-line">
        <Art name="stake" alt="" className="size-full" />
      </div>
      <div className="flex flex-col">
        <p className="pb-[14px] text-[12px] font-medium leading-[15px] tracking-[0.01em] text-ink-3">
          What happens next
        </p>
        <ol className="flex flex-col">
          {steps.map((st, i) => (
            <li key={st.title} className="flex gap-[14px]">
              <span className="flex flex-col items-center gap-1">
                <span
                  className={`inline-flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.25px] bg-canvas text-[12px] leading-[15px] tabular-nums ${
                    i === 0 ? "border-ink text-ink" : "border-line-2 text-ink-3"
                  }`}
                >
                  {i + 1}
                </span>
                {i < steps.length - 1 ? (
                  <span aria-hidden="true" className="w-px flex-1 bg-line-2" />
                ) : null}
              </span>
              <span className="flex flex-col gap-[3px] pb-[18px] pt-0.5">
                <span className="text-[14px] font-medium leading-[17px] text-ink">
                  <Nums>{st.title}</Nums>
                </span>
                <span className="text-[13px] leading-[1.45] text-ink-3">
                  <Nums>{st.desc}</Nums>
                </span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <p className="border-t border-line pt-[14px] text-[13px] leading-[1.45] text-ink-2">
        Secured by your wallet signature. Before never holds your funds —
        withdraw to any Solana wallet, anytime.
      </p>
    </>
  );

  return (
    <StartShell
      step={2}
      fill="addFunds.contourPanel"
      mobileFill="addFunds.contourPanel"
      chip={<PanelChip>USDC on Solana · settles in ~2 sec</PanelChip>}
      caption={{
        text: "Your stake waits here until you place a bet.",
        meta: "Fig. 3 — Contour field · Generative, live",
      }}
      topRight={address ? <WalletChip address={address} /> : null}
      onBack={onBack}
      form={form}
      aside={aside}
    />
  );
}
