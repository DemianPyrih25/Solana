/**
 * GET /api/me/bets and /api/me/balance (PLAN §5.2 F7, F9): reconcile on read, then render.
 */
import type { BalanceResponse, MyBetsServerResponse } from "@/lib/api-types";
import { OFF_STAKE_COSTS } from "../config";
import type { ServerDeps } from "../deps";
import { WHERE_IS_MY_MONEY } from "./copy";
import { isLive } from "./model";
import { maybeReconcileWallet, WalletContext } from "./reconcile";
import { collateralUsd } from "./settlement";
import { freeCrossCollateral } from "./build";
import { liveValuation, toMyBetView, visibleToOwner, type LiveValuation } from "./views";

const r2 = (x: number) => Math.round(x * 100) / 100;

export async function listMyBets(d: ServerDeps, wallet: string): Promise<MyBetsServerResponse> {
  const ctx = new WalletContext(d, wallet);
  let stale = false;
  try {
    const report = await maybeReconcileWallet(d, wallet, ctx);
    if (report && report.errors.length > 0) stale = true;
  } catch {
    stale = true;
  }
  const bets = (await d.store.listBets({ wallet, includeCanary: true, limit: 100 })).filter(visibleToOwner);
  const views = await Promise.all(
    bets.map(async (b) => {
      const quote = b.quoteId ? await d.store.getQuote(b.quoteId) : null;
      let live: LiveValuation | null = null;
      if (isLive(b.status)) {
        try {
          live = await liveValuation(ctx, b, quote);
        } catch {
          stale = true;
        }
      }
      return toMyBetView(b, quote, live, d.now());
    }),
  );
  let balance: number | undefined;
  try {
    const state = await ctx.traderState();
    if (state) balance = r2(freeCrossCollateral(state));
  } catch {
    /* optional */
  }
  return { wallet, bets: views, ...(balance !== undefined ? { balance } : {}), stale, updatedAt: new Date(d.now()).toISOString() };
}

export async function getBalance(d: ServerDeps, wallet: string): Promise<BalanceResponse> {
  const ctx = new WalletContext(d, wallet);
  let stale = false;
  await maybeReconcileWallet(d, wallet, ctx).catch(() => {
    stale = true;
  });
  const [view, state] = await Promise.all([d.trading.traderView(wallet).catch(() => null), ctx.traderState()]);
  if (!state) stale = true;
  const subs = state?.snapshot.subaccounts ?? [];
  const sub0 = subs.find((s) => s.subaccountIndex === 0);
  const balance = sub0 ? (collateralUsd(sub0.collateral) ?? 0) : 0;
  const withdrawableUi = sub0?.margin?.withdrawableQuoteCollateral?.ui;
  const idle = subs
    .filter((s) => s.subaccountIndex > 0 && (s.positions ?? []).length === 0 && (collateralUsd(s.collateral) ?? 0) > 0)
    .map((s) => ({ subaccountIndex: s.subaccountIndex, amount: r2(collateralUsd(s.collateral) ?? 0) }));
  return {
    wallet,
    registered: view?.registered ?? sub0 !== undefined,
    balance: r2(balance),
    withdrawable: withdrawableUi !== undefined && Number.isFinite(Number(withdrawableUi)) ? r2(Number(withdrawableUi)) : null,
    idle,
    idleTotal: r2(idle.reduce((s, x) => s + x.amount, 0)),
    withdrawFeeUsd: OFF_STAKE_COSTS.withdrawFeeUsd,
    whereIsMyMoney: WHERE_IS_MY_MONEY,
    stale,
    updatedAt: new Date(d.now()).toISOString(),
  };
}
