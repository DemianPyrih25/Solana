/** Session API (see ./README.md). */
export { SessionProvider, useSession, type GatePurpose, type GateResult, type Session } from "./SessionProvider";
export { useBetAction, type BetAction, type BetRequest } from "./use-bet-action";
export { demoParamOn, stripDemoParam, resolveKind, type SessionKind } from "./mode";
export type { BetFlowDriver } from "../demo/flow";
