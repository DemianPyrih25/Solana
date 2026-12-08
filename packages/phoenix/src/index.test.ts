import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as phoenix from "./index";

describe("@before/phoenix public surface", () => {
  it("exports the client, helpers and request builders", () => {
    expect(phoenix.PHOENIX_API_BASE).toBe("https://perp-api.phoenix.trade");
    for (const fn of [
      "createPhoenixClient",
      "createHttpClient",
      "marketUnits",
      "toMarketParams",
      "fundingPerDay",
      "buildBracketOpenRequest",
      "buildCancelConditionalOrderRequest",
      "buildReduceOnlyCloseRequest",
      "createPhoenixIxClient",
      "createSolanaRpc",
      "readTxConfig",
      "composeTransaction",
      "verifyTransaction",
      "inspectWireTransaction",
      "describeBetIntent",
      "traderFunding",
      "settlementInput",
      "buildBetTransactions",
      "buildCashOutTransaction",
      "buildRegisterTransaction",
      "submitRegisterTransaction",
      "createTxDeps",
    ] as const) {
      expect(typeof phoenix[fn]).toBe("function");
    }
  });

  it("vendors a parseable OpenAPI spec with the paths the client uses", () => {
    const spec = JSON.parse(readFileSync(new URL("../openapi.json", import.meta.url), "utf8")) as {
      openapi?: unknown;
      paths: Record<string, unknown>;
    };
    expect(typeof spec.openapi).toBe("string");
    for (const p of [
      "/v1/view/exchange/markets",
      "/v1/view/exchange/market/{symbol}",
      "/v1/view/exchange/status",
      "/v1/market/{symbol}/mark-price",
      "/v1/market/{symbol}/stats",
      "/v1/market/{symbol}/stats/latest",
      "/v1/view/orderbook/{symbol}",
      "/v1/candles/{symbol}",
      "/v1/funding/{symbol}/rates",
      "/v1/funding/overview",
      "/v1/users/{user_pubkey}/positions",
      "/v1/users/{user_pubkey}/positions/{position_id}",
      "/v1/trader/state/{authority_pubkey}",
      "/v1/ix/place-isolated-market-order-enhanced",
      "/v1/ix/cancel-conditional-order",
      "/v1/ix/place-isolated-market-order",
      "/v1/ix/place-position-conditional-order",
      "/v1/exchange/build-register-ixs",
      "/v1/exchange/send-register-ixs",
    ]) {
      expect(spec.paths, p).toHaveProperty([p]);
    }
  });
});
