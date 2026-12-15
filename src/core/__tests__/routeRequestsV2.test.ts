import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildDepositAddress,
  buildRoute,
  type BuildRouteBody,
} from "../routes";
import { isRouteError, parseRouteError } from "../routeError";
import { TrustwareConfigStore } from "../../config/store";

const realFetch = globalThis.fetch;
const FROM = "0x1111111111111111111111111111111111111111";
const TO = "0x2222222222222222222222222222222222222222";
const ROUTER = "0x3333333333333333333333333333333333333333";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";

const REQUEST: BuildRouteBody = {
  fromChain: "8453",
  toChain: "8453",
  fromToken: USDC,
  toToken: USDC,
  fromAmount: "1000000",
  fromAddress: FROM,
  toAddress: TO,
};

type Call = { url: string; body: Record<string, unknown> };

function serve(payload: unknown) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify({ data: payload }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        Date: new Date().toUTCString(),
      },
    });
  }) as typeof fetch;
  return calls;
}

const SOL_OWNER = "CA2Xkw6pfxMUdJnfN9AsP6ZaaGxbjHvPKTCY3Ptb6nJ4";
const BTC_OWNER = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";

/** The API's 400 for a Solana sender on Base, as the local backend answered
 *  it on 2026-12-04 (one outcome kept per kind). */
const SENDER_REJECTED = {
  code: "invalid_address",
  error: "request rejected: invalid address",
  providers: [
    {
      name: "relay",
      outcome: "rejected",
      code: "invalid_address",
      message:
        'provider "relay" rejected fromAddress: invalid EVM address format',
    },
    {
      name: "uniswap",
      outcome: "declined",
      code: "chain_unsupported",
      message:
        'provider "uniswap" does not support toChain "solana-mainnet-beta" (solana)',
    },
  ],
  requestId: "7bd9de82-745c-4056-acc9-4d4788e72c50",
};

function refuse(status: number, body: unknown) {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

describe("buildRoute leaves the route's addresses to the API", () => {
  beforeEach(() => {
    TrustwareConfigStore.init({
      apiKey: "test-key",
      routes: { toChain: "8453", toToken: "USDC" },
    });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("sends a Solana sender on Base and throws the API's invalid_address verdict", async () => {
    const calls = refuse(400, SENDER_REJECTED);
    const request: BuildRouteBody = {
      ...REQUEST,
      toChain: "solana-mainnet-beta",
      fromAddress: SOL_OWNER,
      toAddress: SOL_OWNER,
    };

    await assert.rejects(buildRoute(request), (error: unknown) => {
      assert.ok(isRouteError(error));
      assert.equal(error.status, 400);
      assert.equal(error.code, "invalid_address");
      assert.equal(error.message, "request rejected: invalid address");
      assert.deepEqual(parseRouteError(error)?.rejectedField, "fromAddress");
      return true;
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.fromAddress, SOL_OWNER);
  });

  it("sends a Bitcoin-source route with no refund address: nothing is checked locally", async () => {
    const calls = refuse(400, SENDER_REJECTED);
    await assert.rejects(
      buildRoute({
        ...REQUEST,
        fromChain: "bitcoin",
        fromAddress: BTC_OWNER,
      }),
      { name: "RouteError", message: "request rejected: invalid address" }
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.fromChain, "bitcoin");
    assert.equal(calls[0].body.fromAddress, BTC_OWNER);
    assert.equal("refundAddress" in calls[0].body, false);
  });

  it("sends the refund address a host names, as given", async () => {
    const calls = refuse(400, SENDER_REJECTED);
    await assert.rejects(
      buildRoute({
        ...REQUEST,
        fromChain: "bitcoin",
        fromAddress: BTC_OWNER,
        refundAddress: "not-an-address",
      }),
      { name: "RouteError" }
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.refundAddress, "not-an-address");
  });
});

describe("route requests on /api/v2", () => {
  beforeEach(() => {
    TrustwareConfigStore.init({
      apiKey: "test-key",
      routes: { toChain: "8453", toToken: "USDC" },
    });
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("buildRoute posts to /api/v2/routes/route and parses the route", async () => {
    const calls = serve({
      intentId: "intent-1",
      expiresAt: "2099-01-01T00:00:00Z",
      route: {
        provider: "relay",
        estimate: { toAmountUsd: "1.00", fromAmountUsd: "1.01" },
        execution: {
          transaction: {
            to: ROUTER,
            data: "0xdeadbeef",
            value: "0",
            chainId: "8453",
          },
        },
      },
    });

    const route = await buildRoute(REQUEST);

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.trustware.io/api/v2/routes/route");
    assert.equal(route.intentId, "intent-1");
    assert.equal(route.sponsorship, undefined);
    assert.equal(route.txReq.to, ROUTER);
    assert.equal(route.expiresAt.toISOString(), "2099-01-01T00:00:00.000Z");
    assert.equal(route.finalExchangeRate.fromAmountUSD, "1.01");
  });

  it("exposes the preliminary sponsorship hint without requesting a signature", async () => {
    const sponsorship = {
      paymaster: "0x00000000000000000000000000000000000000bb",
      entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
      chainId: "8453",
    };
    const calls = serve({
      intentId: "intent-eligible",
      expiresAt: "2099-01-01T00:00:00Z",
      route: { execution: { transaction: { to: ROUTER, data: "0xdeadbeef" } } },
      sponsorship,
    });

    const route = await buildRoute(REQUEST);

    assert.deepEqual(route.sponsorship, sponsorship);
    assert.equal(calls.length, 1);
  });

  it("buildDepositAddress posts to /api/v2/routes/deposit-address and parses the address", async () => {
    const calls = serve({
      intentId: "intent-2",
      expiresAt: "2099-01-01T00:00:00Z",
      depositAddress: { address: FROM },
      route: { provider: "relay", estimate: { toAmountUsd: "1.00" } },
    });

    const result = await buildDepositAddress(REQUEST);

    assert.equal(
      calls[0].url,
      "https://api.trustware.io/api/v2/routes/deposit-address"
    );
    assert.equal(result.intentId, "intent-2");
    assert.equal(result.depositAddress, FROM);
  });

  for (const [name, spelling] of [
    ["fromAmountUSD", { fromAmountUSD: "12.50" }],
    ["fromAmountUsd", { fromAmountUsd: "12.50" }],
  ] as const) {
    it(`sends a caller's ${name} as fromAmountUsd, alone`, async () => {
      const calls = serve({
        intentId: "intent-3",
        expiresAt: "2099-01-01T00:00:00Z",
        depositAddress: { address: FROM },
        route: { provider: "relay", estimate: { toAmountUsd: "1.00" } },
      });

      await buildDepositAddress({ ...REQUEST, ...spelling });

      assert.equal(calls[0].body.fromAmountUsd, "12.50");
      assert.equal("fromAmountUSD" in calls[0].body, false);
    });
  }
});
