import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  assertRouteNotExpired,
  parseRouteExpiresAt,
  DATE_HEADER_TRUNCATION_MS,
  parseServerClockOffsetMs,
  RouteExpiredError,
} from "src/core/routeExpiry";
import { ResponseShapeError } from "src/core/wire";
import { buildDepositAddress, buildRoute } from "src/core/routes";
import { sendRouteTransaction } from "src/core/tx";
import { quoteRefreshIntervalMs } from "src/widget/lib/quoteCountdown";
import { buildRouteForReview, sendReviewedRoute } from "src/core/signTimeRoute";
import { sendRouteAsUserOperation } from "src/smart-account/send";
import { TrustwareConfigStore } from "src/config/store";
import { walletManager } from "src/wallets/";
import type { BuildRouteResult, WalletInterFaceAPI } from "src/types";
import { mulberry32 } from "src/__tests__/seededRandom";
import {
  EVM_REQUEST,
  json,
  REVIEWED_ESTIMATE,
  ROUTER,
  routeJson,
  type Event,
} from "./routeBackendStub";

const INTENT = "intent-expiry";
const ROUTE_SOURCE = `POST /routes/route for intent "${INTENT}"`;
const DEPOSIT_SOURCE = `POST /routes/deposit-address for intent "${INTENT}"`;

/** Asserts `error` is the ResponseShapeError a broken route response throws. */
function assertShapeError(
  error: unknown,
  expected: {
    source: string;
    field: "expiresAt" | "Date";
    received: unknown;
    message: string;
  }
): true {
  assert.ok(error instanceof ResponseShapeError);
  assert.equal(error.name, "ResponseShapeError");
  assert.equal(error.source, expected.source);
  assert.equal(error.field, expected.field);
  assert.deepEqual(error.received, expected.received);
  assert.equal(error.message, expected.message);
  return true;
}

/** How the message shows what arrived: JSON, or "nothing (missing)". */
const shown = (raw: unknown) =>
  raw === undefined ? "nothing (missing)" : JSON.stringify(raw);

describe("parseRouteExpiresAt", () => {
  const accepted: [string, number][] = [
    ["2026-10-24T10:00:00Z", Date.UTC(2026, 9, 24, 10, 0, 0)],
    ["2026-10-24T10:00:00.5Z", Date.UTC(2026, 9, 24, 10, 0, 0, 500)],
    // Go's RFC3339Nano: nine fraction digits, cut to the millisecond.
    [
      "2026-10-24T10:00:00.123456789+05:30",
      Date.UTC(2026, 9, 24, 4, 30, 0, 123),
    ],
    ["2026-10-24T10:00:00-07:00", Date.UTC(2026, 9, 24, 17, 0, 0)],
    ["2024-02-29T23:59:59Z", Date.UTC(2024, 1, 29, 23, 59, 59)],
  ];
  for (const [raw, ms] of accepted) {
    it(`reads ${raw}`, () => {
      assert.equal(parseRouteExpiresAt(raw, ROUTE_SOURCE).getTime(), ms);
    });
  }

  it("names the source, the field and what arrived", () => {
    assert.throws(
      () => parseRouteExpiresAt("2026-02-30T00:00:00Z", ROUTE_SOURCE),
      (error: unknown) =>
        assertShapeError(error, {
          source: ROUTE_SOURCE,
          field: "expiresAt",
          received: "2026-02-30T00:00:00Z",
          message:
            'POST /routes/route for intent "intent-expiry": field "expiresAt" ' +
            'must be an RFC 3339 timestamp, received "2026-02-30T00:00:00Z"',
        })
    );
  });

  const refused: unknown[] = [
    // Missing or not a string.
    undefined,
    null,
    1792836000000,
    // Malformed.
    "",
    "2026-10-24",
    "2026-10-24T10:00:00",
    "2026-10-24 10:00:00Z",
    "2026-10-24t10:00:00z",
    "2026-10-24T10:00Z",
    "2026-10-24T10:00:00+0530",
    " 2026-10-24T10:00:00Z",
    // Out of range.
    "2026-02-30T00:00:00Z",
    "2025-02-29T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-00-10T00:00:00Z",
    "2026-10-00T00:00:00Z",
    "2026-10-24T24:00:00Z",
    "2026-10-24T10:60:00Z",
    "2026-10-24T10:00:60Z",
    "2026-10-24T10:00:00+24:00",
    "2026-10-24T10:00:00+05:60",
  ];
  for (const raw of refused) {
    it(`refuses ${shown(raw)}`, () => {
      assert.throws(
        () => parseRouteExpiresAt(raw, ROUTE_SOURCE),
        (error: unknown) =>
          assertShapeError(error, {
            source: ROUTE_SOURCE,
            field: "expiresAt",
            received: raw,
            message:
              `${ROUTE_SOURCE}: field "expiresAt" must be an RFC 3339 ` +
              `timestamp, received ${shown(raw)}`,
          })
      );
    });
  }

  it("reads every instant back exactly, in UTC and at any offset", () => {
    const random = mulberry32(251);
    // Year 1970 to 9999: the range a four-digit RFC 3339 year spans.
    const maxMs = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
    for (let i = 0; i < 2000; i++) {
      const ms = Math.floor(random() * maxMs);
      const utc = new Date(ms).toISOString();
      assert.equal(parseRouteExpiresAt(utc, ROUTE_SOURCE).getTime(), ms, utc);

      const offsetMinutes = Math.floor(random() * (2 * 23 * 60 + 1)) - 23 * 60;
      const local = new Date(ms + offsetMinutes * 60_000);
      const sign = offsetMinutes < 0 ? "-" : "+";
      const abs = Math.abs(offsetMinutes);
      const pad = (n: number) => String(n).padStart(2, "0");
      const shifted =
        local.toISOString().slice(0, -1) +
        `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
      // Only instants whose local wall time stays in years 0000-9999.
      if (!/^\d{4}-/.test(shifted)) continue;
      assert.equal(
        parseRouteExpiresAt(shifted, ROUTE_SOURCE).getTime(),
        ms,
        shifted
      );
    }
  });
});

describe("assertRouteNotExpired", () => {
  const expiresAt = new Date(Date.UTC(2026, 9, 24, 10, 0, 0));
  // The server's clock runs 1234 ms ahead of this device's, and can read
  // up to 999 ms past its truncated Date.
  const route = { intentId: INTENT, expiresAt, serverClockOffsetMs: 1234 };
  const latest = 1234 + DATE_HEADER_TRUNCATION_MS;

  it("is the header's one-second truncation, less a millisecond", () => {
    assert.equal(DATE_HEADER_TRUNCATION_MS, 999);
  });

  it("lets a route through until the latest server time reaches its expiry", () => {
    assertRouteNotExpired(route, expiresAt.getTime() - latest - 1);
  });

  it("refuses it when the latest server time reaches the expiry, and after", () => {
    // Equal is expired.
    for (const deviceNow of [
      expiresAt.getTime() - latest,
      expiresAt.getTime() - latest + 1,
    ]) {
      assert.throws(
        () => assertRouteNotExpired(route, deviceNow),
        (error: unknown) => {
          assert.ok(error instanceof RouteExpiredError);
          assert.equal(error.name, "RouteExpiredError");
          assert.equal(error.intentId, INTENT);
          assert.equal(error.expiresAt, expiresAt);
          assert.equal(
            error.message,
            `Route intent ${INTENT} expired at 2026-10-24T10:00:00.000Z, so ` +
              `it was not sent. Build a new route and send that instead.`
          );
          return true;
        }
      );
    }
  });

  it("refuses a route that carries no usable offset rather than guess one", () => {
    for (const offset of [undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () =>
          assertRouteNotExpired(
            {
              intentId: INTENT,
              expiresAt,
              serverClockOffsetMs: offset as number,
            },
            expiresAt.getTime() - 60_000
          ),
        {
          message:
            `Route intent ${INTENT} has no usable server clock offset (got ` +
            `${String(offset)}); a route must come from buildRoute or carry ` +
            `the offset its response's Date header gave.`,
        }
      );
    }
  });

  it("refuses exactly when the server's now has reached the expiry, over the whole range", () => {
    const random = mulberry32(433);
    for (let i = 0; i < 5000; i++) {
      const expiry = Math.floor(random() * 4_102_444_800_000);
      // Device clocks up to a day off either way.
      const offset = Math.floor((random() - 0.5) * 2 * 86_400_000);
      // Straddle the boundary densely, and cover far either side of it.
      const delta =
        random() < 0.5
          ? Math.floor(random() * 5) - 2
          : Math.floor((random() - 0.5) * 2 * 86_400_000);
      const deviceNow = expiry - offset - DATE_HEADER_TRUNCATION_MS + delta;
      const judged = {
        intentId: INTENT,
        expiresAt: new Date(expiry),
        serverClockOffsetMs: offset,
      };
      let threw = false;
      try {
        assertRouteNotExpired(judged, deviceNow);
      } catch (error) {
        assert.ok(error instanceof RouteExpiredError);
        threw = true;
      }
      assert.equal(
        threw,
        deviceNow + offset + 999 >= expiry,
        `expiry ${expiry}, offset ${offset}, device now ${deviceNow}`
      );
    }
  });
});

describe("parseServerClockOffsetMs", () => {
  const deviceNow = Date.UTC(2026, 9, 24, 10, 5, 0, 250);

  it("is the server's Date minus this device's clock at arrival", () => {
    assert.equal(
      parseServerClockOffsetMs(
        "Sat, 24 Oct 2026 10:00:00 GMT",
        deviceNow,
        ROUTE_SOURCE
      ),
      -300_250
    );
    assert.equal(
      parseServerClockOffsetMs(
        "Sat, 24 Oct 2026 10:07:00 GMT",
        deviceNow,
        ROUTE_SOURCE
      ),
      119_750
    );
  });

  it("refuses a response without one, as a missing Date", () => {
    assert.throws(
      () => parseServerClockOffsetMs(null, deviceNow, ROUTE_SOURCE),
      (error: unknown) =>
        assertShapeError(error, {
          source: ROUTE_SOURCE,
          field: "Date",
          received: undefined,
          message:
            'POST /routes/route for intent "intent-expiry": field "Date" ' +
            "must be an HTTP IMF-fixdate header, received nothing (missing)",
        })
    );
  });

  for (const garbage of [
    "",
    "yesterday",
    "2026-10-24T10:00:00Z",
    "Sat, 24 Oct 2026 10:00:00 UTC",
    "Saturday, 24-Oct-26 10:00:00 GMT",
    "Sat Oct 24 10:00:00 2026",
    "Sun, 24 Oct 2026 10:00:00 GMT",
    "Sat, 31 Feb 2026 10:00:00 GMT",
    "Sat, 24 Oct 2026 25:00:00 GMT",
    " Sat, 24 Oct 2026 10:00:00 GMT",
  ]) {
    it(`refuses ${JSON.stringify(garbage)}`, () => {
      assert.throws(
        () => parseServerClockOffsetMs(garbage, deviceNow, ROUTE_SOURCE),
        (error: unknown) =>
          assertShapeError(error, {
            source: ROUTE_SOURCE,
            field: "Date",
            received: garbage,
            message:
              `${ROUTE_SOURCE}: field "Date" must be an HTTP IMF-fixdate ` +
              `header, received ${JSON.stringify(garbage)}`,
          })
      );
    });
  }
});

// ── At the API boundary ─────────────────────────────────────────────────────

const realFetch = globalThis.fetch;

function initConfig() {
  TrustwareConfigStore.init({
    apiKey: "test-key",
    routes: { toChain: "8453", toToken: "USDC" },
  });
}

describe("buildRoute and buildDepositAddress carry the expiry", () => {
  beforeEach(initConfig);
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const routeBody = (expiresAt: unknown) => ({
    data: {
      intentId: INTENT,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      route: {
        estimate: REVIEWED_ESTIMATE,
        execution: {
          transaction: {
            to: ROUTER,
            data: "0xaa",
            value: "0",
            chainId: "8453",
          },
        },
      },
    },
  });
  const depositBody = (expiresAt: unknown) => ({
    data: {
      intentId: INTENT,
      ...(expiresAt === undefined ? {} : { expiresAt }),
      depositAddress: { address: ROUTER, expiresAt: "2026-10-24T11:00:00Z" },
      route: { estimate: REVIEWED_ESTIMATE },
    },
  });
  const serve = (body: unknown) =>
    (async () => json(200, body)) as unknown as typeof fetch;

  it("parses the route's expiresAt", async () => {
    globalThis.fetch = serve(routeBody("2026-10-24T10:30:00Z"));
    const route = await buildRoute(EVM_REQUEST);
    assert.equal(route.expiresAt.getTime(), Date.UTC(2026, 9, 24, 10, 30));
  });

  it("refuses a route without one", async () => {
    globalThis.fetch = serve(routeBody(undefined));
    await assert.rejects(buildRoute(EVM_REQUEST), (error: unknown) =>
      assertShapeError(error, {
        source: ROUTE_SOURCE,
        field: "expiresAt",
        received: undefined,
        message:
          `${ROUTE_SOURCE}: field "expiresAt" must be an RFC 3339 ` +
          "timestamp, received nothing (missing)",
      })
    );
  });

  it("parses the deposit-address route's top-level expiresAt, not the deposit window's", async () => {
    globalThis.fetch = serve(depositBody("2026-10-24T10:30:00Z"));
    const route = await buildDepositAddress(EVM_REQUEST);
    assert.equal(route.expiresAt.getTime(), Date.UTC(2026, 9, 24, 10, 30));
  });

  it("refuses a deposit-address route without one", async () => {
    globalThis.fetch = serve(depositBody(undefined));
    await assert.rejects(buildDepositAddress(EVM_REQUEST), (error: unknown) =>
      assertShapeError(error, {
        source: DEPOSIT_SOURCE,
        field: "expiresAt",
        received: undefined,
        message:
          `${DEPOSIT_SOURCE}: field "expiresAt" must be an RFC 3339 ` +
          "timestamp, received nothing (missing)",
      })
    );
  });
});

describe("expiry is judged on the server's clock", () => {
  // 2026-10-24 10:00 by the server; the device's clock is set per test.
  const SERVER_DATE = "Sat, 24 Oct 2026 10:00:00 GMT";
  const SERVER_NOW = Date.UTC(2026, 9, 24, 10, 0, 0);
  const realNow = Date.now;
  let calls: string[];

  beforeEach(async () => {
    initConfig();
    calls = [];
    walletManager.attachWallet(recordingWallet(calls));
    await new Promise((resolve) => setImmediate(resolve));
    calls.length = 0;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    Date.now = realNow;
  });

  /** Serve `body` with `date` as its Date header (none when null). */
  function serveDated(body: unknown, date: string | null) {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ...(date === null ? {} : { Date: date }),
        },
      })) as unknown as typeof fetch;
  }
  const route = (expiresAt: string) => ({
    data: {
      intentId: INTENT,
      expiresAt,
      route: {
        estimate: REVIEWED_ESTIMATE,
        execution: {
          transaction: {
            to: ROUTER,
            data: "0xaa",
            value: "0",
            chainId: "8453",
          },
        },
      },
    },
  });
  const deposit = (expiresAt: string) => ({
    data: {
      intentId: INTENT,
      expiresAt,
      depositAddress: { address: ROUTER },
      route: { estimate: REVIEWED_ESTIMATE },
    },
  });

  it("doesn't let a device clock 5 minutes ahead make a fresh route look expired", async () => {
    const deviceNow = SERVER_NOW + 5 * 60_000;
    Date.now = () => deviceNow;
    serveDated(route("2026-10-24T10:01:00Z"), SERVER_DATE);

    const built = await buildRoute(EVM_REQUEST);

    assert.equal(built.serverClockOffsetMs, -300_000);
    assert.equal(built.expiresAt.getTime(), SERVER_NOW + 60_000);
    // By the server's clock the route has a minute left, less the 999 ms
    // the header's truncation might hide: the quote counts that down, not
    // "expired, refresh now".
    assert.equal(quoteRefreshIntervalMs(120_000, deviceNow, built), 59_001);
    // And the send goes ahead to the wallet instead of refusing.
    await assert.rejects(sendRouteTransaction(built, 8453), {
      message: "Unexpected wallet request: eth_sendTransaction",
    });
    assert.ok(calls.includes("eth_sendTransaction"));
  });

  it("carries the offset on a deposit-address route too", async () => {
    Date.now = () => SERVER_NOW + 5 * 60_000;
    serveDated(deposit("2026-10-24T10:01:00Z"), SERVER_DATE);
    const built = await buildDepositAddress(EVM_REQUEST);
    assert.equal(built.serverClockOffsetMs, -300_000);
  });

  it("refuses a route past expiry on the server's clock, though the device clock says it's fresh", async () => {
    // The device runs 5 minutes behind; the server is past the expiry.
    Date.now = () => Date.UTC(2026, 9, 24, 9, 57, 0);
    serveDated(route("2026-10-24T10:01:00Z"), "Sat, 24 Oct 2026 10:02:00 GMT");

    const built = await buildRoute(EVM_REQUEST);

    assert.equal(built.serverClockOffsetMs, 300_000);
    await assert.rejects(sendRouteTransaction(built, 8453), {
      name: "RouteExpiredError",
      message:
        `Route intent ${INTENT} expired at 2026-10-24T10:01:00.000Z, so it ` +
        `was not sent. Build a new route and send that instead.`,
    });
    assert.deepEqual(calls, []);
    assert.equal(
      quoteRefreshIntervalMs(60_000, Date.now(), built),
      1,
      "an expired quote is refreshed at once"
    );
  });

  it("refuses a route whose expiry falls inside the header's second, and sends one 2 s past it", async () => {
    // The device reads the header the instant it arrives, 5 minutes ahead.
    const deviceNow = SERVER_NOW + 5 * 60_000;
    Date.now = () => deviceNow;
    const cases: [string, "refused" | "sent"][] = [
      // 500 ms after 10:00:00: the server may already be at 10:00:00.999.
      ["2026-10-24T10:00:00.500Z", "refused"],
      // Equal to the latest the server's clock can read is expired.
      ["2026-10-24T10:00:00.999Z", "refused"],
      ["2026-10-24T10:00:01.000Z", "sent"],
      ["2026-10-24T10:00:02.000Z", "sent"],
    ];
    for (const [expiresAt, verdict] of cases) {
      serveDated(route(expiresAt), SERVER_DATE);
      const built = await buildRoute(EVM_REQUEST);
      assert.equal(built.serverClockOffsetMs, -300_000);
      await assert.rejects(
        sendRouteTransaction(built, 8453),
        verdict === "refused"
          ? { name: "RouteExpiredError" }
          : { message: "Unexpected wallet request: eth_sendTransaction" },
        `expiresAt ${expiresAt}`
      );
    }
  });

  const dateError = (source: string, received: unknown) => ({
    source,
    field: "Date" as const,
    received,
    message:
      `${source}: field "Date" must be an HTTP IMF-fixdate header, ` +
      `received ${shown(received)}`,
  });

  it("refuses a route response without a Date header", async () => {
    serveDated(route("2026-10-24T10:01:00Z"), null);
    await assert.rejects(buildRoute(EVM_REQUEST), (error: unknown) =>
      assertShapeError(error, dateError(ROUTE_SOURCE, undefined))
    );
  });

  it("refuses a route response whose Date header is garbage", async () => {
    serveDated(route("2026-10-24T10:01:00Z"), "not a date");
    await assert.rejects(buildRoute(EVM_REQUEST), (error: unknown) =>
      assertShapeError(error, dateError(ROUTE_SOURCE, "not a date"))
    );
  });

  it("refuses a deposit-address response without a Date header", async () => {
    serveDated(deposit("2026-10-24T10:01:00Z"), null);
    await assert.rejects(buildDepositAddress(EVM_REQUEST), (error: unknown) =>
      assertShapeError(error, dateError(DEPOSIT_SOURCE, undefined))
    );
  });
});

/** Records every wallet call; answers only what a send needs. */
function recordingWallet(calls: string[]): WalletInterFaceAPI {
  return {
    ecosystem: "evm",
    type: "eip1193",
    getAddress: async () => {
      calls.push("getAddress");
      return "0x1111111111111111111111111111111111111111";
    },
    getChainId: async () => {
      calls.push("getChainId");
      return 8453;
    },
    switchChain: async () => {
      calls.push("switchChain");
    },
    request: async (args: { method: string }) => {
      calls.push(args.method);
      throw new Error(`Unexpected wallet request: ${args.method}`);
    },
  } as unknown as WalletInterFaceAPI;
}

function routeExpiringAt(expiresAt: Date): BuildRouteResult {
  return {
    intentId: INTENT,
    txReq: { to: ROUTER, data: "0xaa", value: "0", chainId: "8453" },
    actions: [],
    finalExchangeRate: {},
    route: { estimate: REVIEWED_ESTIMATE },
    expiresAt,
    serverClockOffsetMs: 0,
  };
}

describe("an expired route is never sent", () => {
  let calls: string[];
  beforeEach(async () => {
    initConfig();
    calls = [];
    walletManager.attachWallet(recordingWallet(calls));
    // Attaching reads the address and chain for the identity; only what a
    // send asks of the wallet counts.
    await new Promise((resolve) => setImmediate(resolve));
    calls.length = 0;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("sendRouteTransaction refuses it before consulting the wallet", async () => {
    const expiresAt = new Date(Date.now() - 1);
    await assert.rejects(
      sendRouteTransaction(routeExpiringAt(expiresAt), 8453),
      {
        name: "RouteExpiredError",
        message:
          `Route intent ${INTENT} expired at ${expiresAt.toISOString()}, so ` +
          `it was not sent. Build a new route and send that instead.`,
      }
    );
    assert.deepEqual(calls, []);
  });

  it("sendRouteTransaction refuses it when it expired during the approval", async () => {
    const sent: string[] = [];
    // Past the 999 ms the Date header's truncation allows for, then 60 ms
    // more: time for the approve, not for the route.
    const expiresAt = new Date(Date.now() + 999 + 60);
    walletManager.attachWallet({
      ecosystem: "evm",
      type: "eip1193",
      getAddress: async () => "0x1111111111111111111111111111111111111111",
      getChainId: async () => 8453,
      switchChain: async () => {},
      request: async (args: { method: string; params?: unknown[] }) => {
        assert.equal(args.method, "eth_sendTransaction");
        const tx = (args.params as Record<string, string>[])[0];
        sent.push(tx.to);
        return `0x${"a".repeat(64)}`;
      },
    } as unknown as WalletInterFaceAPI);
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v2/sdk/rpc/evm/allowance")) {
        return json(200, { success: true, data: { allowance: "0" } });
      }
      if (url.includes("/v2/sdk/rpc/evm/tx-status")) {
        // The approve takes longer to confirm than the route has left.
        await new Promise((resolve) => setTimeout(resolve, 120));
        return json(200, { success: true, data: { status: "success" } });
      }
      if (url.includes("/steps/0/receipt")) return json(200, { data: {} });
      throw new Error(`Unexpected request: ${url}`);
    }) as typeof fetch;
    const token = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
    const route: BuildRouteResult = {
      ...routeExpiringAt(expiresAt),
      route: {
        estimate: REVIEWED_ESTIMATE,
        execution: {
          approvals: [
            {
              chainId: "8453",
              tokenAddress: token,
              spender: ROUTER,
              amount: "1",
            },
          ],
        },
      },
    };

    await assert.rejects(sendRouteTransaction(route, 8453), {
      name: "RouteExpiredError",
    });
    assert.deepEqual(sent, [token], "the approve went out, the route didn't");
  });

  it("sendReviewedRoute refuses an expired EVM route: nothing signed, nothing committed", async () => {
    const events: Event[] = [];
    // Dated to the second, like a real server; the route expires 40 ms
    // into that second on the server's clock.
    const serverDate = new Date().toUTCString();
    const expiresAt = new Date(Date.parse(serverDate) + 40);
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/v2/routes/route")) {
        const body = routeJson("intent-evm", REVIEWED_ESTIMATE, {
          evm: "0xaaaa",
        });
        return new Response(
          JSON.stringify({
            data: { ...body.data, expiresAt: expiresAt.toISOString() },
          }),
          { status: 200, headers: { Date: serverDate } }
        );
      }
      events.push({ kind: "receipt", intentId: url, txHash: "" });
      throw new Error(`Unexpected request: ${url}`);
    }) as typeof fetch;
    const reviewed = await buildRouteForReview(EVM_REQUEST);
    // The user reads the review screen past the expiry.
    await new Promise((resolve) => setTimeout(resolve, 60));

    await assert.rejects(sendReviewedRoute(reviewed, 8453), {
      name: "RouteExpiredError",
    });
    assert.deepEqual(calls, []);
    assert.deepEqual(events, []);
  });

  it("sendRouteAsUserOperation refuses it before consulting the wallet", async () => {
    const expiresAt = new Date(Date.now() - 1);
    await assert.rejects(
      sendRouteAsUserOperation({
        route: {
          ...routeExpiringAt(expiresAt),
          sponsorship: {
            paymaster: ROUTER,
            entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
            chainId: "8453",
          },
        },
        fromToken: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
        fromAmountWei: 1n,
        eoaAddress: "0x1111111111111111111111111111111111111111",
        chainId: 8453,
        viemChain: {
          id: 8453,
          name: "Base",
          nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: { default: { http: ["http://unused.invalid"] } },
        },
        eip1193Request: async (args) => {
          calls.push(args.method);
          throw new Error(`Unexpected wallet request: ${args.method}`);
        },
      }),
      { name: "RouteExpiredError" }
    );
    assert.deepEqual(calls, []);
  });
});
