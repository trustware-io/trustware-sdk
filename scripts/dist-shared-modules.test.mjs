/* global Response */
/**
 * BVT-494: every entry point of the built package must share one copy of
 * each module, so an error thrown by one entry passes `instanceof` against
 * the class another entry exports, and state (the config store, the wallet
 * manager) is the same object whichever entry a host imports it from.
 *
 * Reads dist/, so it runs after `npm run build`.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const require = createRequire(import.meta.url);

const ENTRIES = [
  "index",
  "core",
  "wallet",
  "widget",
  "constants",
  "smart-account",
];
const FORMATS = ["mjs", "cjs"];

/** Every error class in src/, by the name its definition gives it. */
const ERROR_CLASSES = [
  "HttpError",
  "OutcomeUnknownError",
  "RateLimitError",
  "ReceiptCommitError",
  "ResponseShapeError",
  "RouteError",
  "RouteExpiredError",
  "SDKRPCError",
  "SolanaExpiredBeforeSendError",
  "TrustwareError",
];

async function loadEntry(entry, format) {
  const file = resolve(dist, `${entry}.${format}`);
  return format === "cjs" ? require(file) : import(pathToFileURL(file).href);
}

async function loadAll(format) {
  const modules = {};
  for (const entry of ENTRIES) modules[entry] = await loadEntry(entry, format);
  return modules;
}

/** An expired route, so `sendRouteAsUserOperation` throws before any I/O. */
function expiredRoute() {
  return {
    intentId: "intent-bvt-494",
    expiresAt: new Date("2026-01-01T00:00:00Z"),
    serverClockOffsetMs: 0,
    txReq: { to: "0x0000000000000000000000000000000000000001", data: "0x" },
  };
}

async function withFetch(stub, run) {
  const original = globalThis.fetch;
  globalThis.fetch = stub;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

/** `/sdk/validate` answers 200; a status read answers a body that is not JSON. */
async function brokenStatusFetch(url) {
  if (String(url).includes("/route-intent/")) {
    return new Response("<html>not json</html>", { status: 200 });
  }
  return new Response("{}", {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function rejection(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("expected the call to throw");
}

for (const format of FORMATS) {
  test(`[${format}] an export shared by two entries is the same object in both`, async () => {
    const modules = await loadAll(format);
    const firstSeen = new Map();
    let shared = 0;
    for (const entry of ENTRIES) {
      for (const [name, value] of Object.entries(modules[entry])) {
        if (name === "default" || name === "__esModule") continue;
        const seen = firstSeen.get(name);
        if (!seen) {
          firstSeen.set(name, { entry, value });
          continue;
        }
        shared += 1;
        assert.ok(
          Object.is(seen.value, value),
          `${name} from ${entry}.${format} is not the one from ${seen.entry}.${format}`
        );
      }
    }
    // index re-exports core's facade and errors, so this is far from empty;
    // a refactor that made the two entries disjoint would make it vacuous.
    assert.ok(
      shared >= 20,
      `only ${shared} exports are shared between entries`
    );
  });

  test(`[${format}] each error class is defined in exactly one dist file`, () => {
    const files = readdirSync(dist).filter((file) =>
      file.endsWith(`.${format}`)
    );
    for (const name of ERROR_CLASSES) {
      const definition = new RegExp(
        `\\bclass ${name}\\b|\\b${name} = class\\b`
      );
      const definedIn = files.filter((file) =>
        definition.test(readFileSync(resolve(dist, file), "utf8"))
      );
      assert.equal(
        definedIn.length,
        1,
        `${name} is defined in ${definedIn.length} .${format} files: ${definedIn.join(", ")}`
      );
    }
  });

  test(`[${format}] RouteExpiredError thrown by smart-account passes instanceof against index and core`, async () => {
    const modules = await loadAll(format);
    const error = await rejection(
      modules["smart-account"].sendRouteAsUserOperation({
        route: expiredRoute(),
        chainId: 8453,
        eip1193Request: async () => assert.fail("nothing may be requested"),
      })
    );
    assert.equal(error.name, "RouteExpiredError");
    assert.equal(error.intentId, "intent-bvt-494");
    assert.ok(error instanceof modules.index.RouteExpiredError);
    assert.ok(error instanceof modules.core.RouteExpiredError);
    assert.ok(error instanceof Error);
  });

  test(`[${format}] ResponseShapeError thrown by core passes instanceof against index`, async () => {
    const modules = await loadAll(format);
    const error = await withFetch(brokenStatusFetch, async () => {
      await modules.core.Trustware.init({
        apiKey: "test_api_key",
        routes: {
          toChain: 8453,
          toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        },
      });
      return rejection(modules.core.Trustware.getStatus("intent-bvt-494"));
    });
    assert.equal(error.name, "ResponseShapeError");
    assert.equal(error.field, "body");
    assert.equal(error.received, "<html>not json</html>");
    assert.ok(error instanceof modules.index.ResponseShapeError);
    assert.ok(error instanceof modules.core.ResponseShapeError);
  });

  test(`[${format}] config set through index is the config core reads`, async () => {
    const modules = await loadAll(format);
    await withFetch(brokenStatusFetch, () =>
      modules.index.Trustware.init({
        apiKey: "key_set_through_index",
        routes: {
          toChain: 8453,
          toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        },
      })
    );
    assert.equal(
      modules.core.Trustware.getConfig().apiKey,
      "key_set_through_index"
    );
  });
}
