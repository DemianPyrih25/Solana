import { Children, type ReactNode } from "react";

/**
 * A price, percentage or dollar amount inside running text: "$61.83", "−$10.00", "+12.4%",
 * "31.9%", "$1.2k", "2.4". Plain integers ("3 bets", "Dec 6, 2026", "24h") are left alone.
 */
const FIGURE = /([−+-]?\$?\d(?:[\d,]*\d)?(?:\.\d+)?(?:[kKmM](?![A-Za-z]))?%?)/;

function isFigure(token: string): boolean {
  return /[$%.]/.test(token);
}

/** Splits a string into text and `.num` spans (mono, tabular) around each figure. */
export function figures(text: string): ReactNode {
  const parts = text.split(FIGURE);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 && isFigure(part) ? (
      <span key={i} className="num">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/**
 * Mixed copy with figures in it ("Fees + funding $0.42 · from your stake", "entry 31.9%"): the
 * words stay in the surrounding sans, each figure is set in the mono `.num`. Only top-level string
 * children are split; elements pass through untouched. Renders no wrapper of its own, so inside a
 * flex row wrap it in a single <span> to keep it one flex item.
 */
export function Nums({ children }: { children?: ReactNode }) {
  return <>{Children.map(children, (child) => (typeof child === "string" ? figures(child) : child))}</>;
}
