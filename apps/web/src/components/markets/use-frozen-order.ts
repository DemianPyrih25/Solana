"use client";

import { useState } from "react";

/**
 * A list order that holds still while live prices move. `arrange` (sort / filter) runs when the
 * screen first renders and again only when `key` changes (the person picks another sort, filter or
 * search) or the set of items changes (a market is listed or delisted). In between, the items keep
 * their places and only their numbers update, so rows never jump under the pointer on the 5 s
 * refresh (daily use: a list you can read and click without it reshuffling).
 */
export function useFrozenOrder<T>(items: readonly T[], idOf: (item: T) => string, arrange: (items: readonly T[]) => readonly T[], key: string): T[] {
  const fullKey = `${key}#${items.map(idOf).sort().join(",")}`;
  const [frozen, setFrozen] = useState(() => ({ key: fullKey, order: arrange(items).map(idOf) }));
  let order = frozen.order;
  if (frozen.key !== fullKey) {
    // Adjusting state while rendering (React's documented pattern for state derived from props).
    order = arrange(items).map(idOf);
    setFrozen({ key: fullKey, order });
  }
  const byId = new Map(items.map((item) => [idOf(item), item] as const));
  return order.flatMap((id) => {
    const item = byId.get(id);
    return item === undefined ? [] : [item];
  });
}
