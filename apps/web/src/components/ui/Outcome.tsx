import type { ReactNode } from "react";
import { outcomeCopy, type OutcomeAmounts } from "@/lib/outcomes";
import { Nums } from "./Nums";

/**
 * The one outcome line used on every card (landing, markets, ticker): profit / loss first,
 * "get back" second, as on the bet ticket. `.t-payout` type (12 ink-3, values 500 sage / clay).
 *
 *   If right +$12.94 · If wrong −$6.32
 *   get back $22.94 if right · $3.68 if wrong
 */
export function OutcomeLine({
  stake,
  outcomes,
  back = true,
  pending = "—",
  wrap = false,
  className = "",
}: {
  stake: number;
  outcomes: OutcomeAmounts | undefined;
  /** Show the "get back" line under it. */
  back?: boolean;
  /** Shown in place of each value until the engine answers. */
  pending?: ReactNode;
  /** Narrow cards: "If wrong" may move under "If right". */
  wrap?: boolean;
  className?: string;
}) {
  const c = outcomes ? outcomeCopy(stake, outcomes) : null;
  return (
    <span className={`t-payout flex min-w-0 flex-col gap-0.5 ${className}`}>
      <span className={wrap ? "" : "whitespace-nowrap"}>
        <span className="inline-block whitespace-nowrap">
          If right <b className="text-up-text">{c ? c.right : pending}</b>
        </span>{" "}
        <span className="inline-block whitespace-nowrap">
          <span aria-hidden="true">·</span> If wrong <b className="text-down-text">{c ? c.wrong : pending}</b>
        </span>
      </span>
      {back && c ? (
        <span className="whitespace-nowrap">
          <Nums>{c.back}</Nums>
        </span>
      ) : null}
    </span>
  );
}
