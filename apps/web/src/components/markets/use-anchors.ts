"use client";

/**
 * Client side of anchors.ts: the Markets screen keeps today's anchors in state (starting from what
 * the server read from the cookie), re-anchors a market only when its questions stop holding, and
 * writes the cookie back so the next visit today asks the same questions. Every part of the screen
 * reads the questions through `useQuestionLevels()` instead of `headlineLevels(mark)`.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { MarketSummary } from "@/lib/api/types";
import { headlineLevels, type Levels } from "@/lib/levels";
import { ANCHOR_COOKIE, anchorFor, resolveAnchors, serializeAnchors, utcDay, type Anchors } from "./anchors";

export interface QuestionLevels {
  /** The price today's questions for this market are worked out from. */
  readonly anchorOf: (m: MarketSummary) => number;
  /** Today's headline question ("$70 before $58?") for this market. */
  readonly headlineOf: (m: MarketSummary) => Levels;
}

const byMark: QuestionLevels = {
  anchorOf: (m) => m.mark,
  headlineOf: (m) => headlineLevels(m.mark),
};

export const QuestionLevelsContext = createContext<QuestionLevels>(byMark);

export function useQuestionLevels(): QuestionLevels {
  return useContext(QuestionLevelsContext);
}

/** Today's anchors for `markets`, kept in state and mirrored to the cookie. */
export function useAnchors(markets: readonly MarketSummary[], initial: Anchors): QuestionLevels {
  const [anchors, setAnchors] = useState<Anchors>(() => resolveAnchors(markets, initial));
  const next = resolveAnchors(markets, anchors);
  // Adjusting state while rendering (React's pattern for state derived from props): a market seen
  // for the first time, or whose question was answered, gets its anchor now.
  if (next !== anchors) setAnchors(next);

  useEffect(() => {
    if (Object.keys(anchors).length === 0) return;
    // Until the end of the UTC day (the server ignores other days' anchors anyway).
    const end = new Date(`${utcDay()}T23:59:59Z`);
    document.cookie = `${ANCHOR_COOKIE}=${serializeAnchors(anchors, utcDay())}; Path=/markets; Expires=${end.toUTCString()}; SameSite=Lax`;
  }, [anchors]);

  const anchorOf = useCallback((m: MarketSummary) => anchorFor(m, next), [next]);
  return useMemo(() => ({ anchorOf, headlineOf: (m: MarketSummary) => headlineLevels(anchorOf(m)) }), [anchorOf]);
}
