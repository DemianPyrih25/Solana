/**
 * @before/core: pure TypeScript bet math (PLAN §4, Appendix A). Zero runtime dependencies.
 * Floats are for display only; on-chain values are integers (ticks, base lots, native USDC).
 *
 * Reference: reference/bet.py (verbatim Appendix A); golden cases: test/golden.json.
 */
export const CORE_PACKAGE = "@before/core" as const;

export * from "./types";
export * from "./probability";
export * from "./hitting";
export * from "./sizing";
export * from "./snap";
export * from "./orders";
export * from "./outcomes";
export * from "./cashout";
export * from "./guards";
export * from "./quote";
export * from "./programs";
