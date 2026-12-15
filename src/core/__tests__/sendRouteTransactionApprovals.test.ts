import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it } from "node:test";
import { keccak256 } from "viem";
import { sendRouteTransaction } from "src/core/tx";
import { walletManager } from "src/wallets/";
import { TrustwareConfigStore } from "src/config/store";
import type {
  BuildRouteResult,
  RouteApproval,
  WalletInterFaceAPI,
} from "src/types";

const OWNER = "0x1111111111111111111111111111111111111111";
const TOKEN = "0x2222222222222222222222222222222222222222";
const SPENDER = "0x09aea4b2242abc8bb4bb78d537a67a245a7bec64";
const ROUTER = "0x3333333333333333333333333333333333333333";
const MAIN_TX_DATA = "0xdeadbeef";
const HINT = {
  paymaster: "0x00000000000000000000000000000000000000bb",
  entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  chainId: "8453",
};

/** `chainId` is the chain the wallet was on when it was asked to send. */
type SentTx = { to: string; data: string; chainId: number };

/**
 * A minimal eip1193 EVM wallet that records every transaction it is asked
 * to send and returns a fake hash.
 */
function makeFakeWallet(sent: SentTx[]): WalletInterFaceAPI {
  let chainId = 8453;
  return {
    ecosystem: "evm",
    type: "eip1193",
    getAddress: async () => OWNER,
    getChainId: async () => chainId,
    switchChain: async (target: number) => {
      chainId = target;
    },
    request: async (args: { method: string; params?: unknown[] }) => {
      if (args.method === "eth_sendTransaction") {
        const tx = (args.params as Record<string, string>[])[0];
        sent.push({ to: tx.to, data: tx.data, chainId });
        return `0x${String(sent.length).padStart(64, "0")}`;
      }
      throw new Error(`Unexpected wallet request: ${args.method}`);
    },
  } as unknown as WalletInterFaceAPI;
}

function jsonResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Serve the SDK RPC endpoints ensureApprovals touches. Reports a zero
 * allowance, so any allowance check that runs leads straight to an
 * approve prompt — exactly the stale-read shape from BVT-330.
 */
function stubFetch(calls: { allowanceChecks: number }) {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url.includes("/v2/sdk/rpc/evm/allowance")) {
      calls.allowanceChecks += 1;
      return jsonResponse({ success: true, data: { allowance: "0" } });
    }
    if (url.includes("/v2/sdk/rpc/evm/tx-status")) {
      return jsonResponse({ success: true, data: { status: "success" } });
    }
    return jsonResponse({ success: true, data: {} });
  };
}

/** `approval` overrides fields of the plan's one router approval. */
function makeBuild(approval: Partial<RouteApproval> = {}): BuildRouteResult {
  return {
    intentId: "intent-bvt-330",
    txReq: { to: ROUTER, data: MAIN_TX_DATA, value: "0", chainId: "8453" },
    actions: [],
    finalExchangeRate: {},
    expiresAt: new Date("2099-01-01T00:00:00Z"),
    serverClockOffsetMs: 0,
    route: {
      estimate: { fromAmount: "1000302", toAmount: "1000000" },
      execution: {
        approvals: [
          {
            chainId: "8453",
            tokenAddress: TOKEN,
            spender: SPENDER,
            amount: "1000302",
            ...approval,
          },
        ],
      },
    },
  } as BuildRouteResult;
}

describe("sendRouteTransaction approvals ownership (BVT-330)", () => {
  const realFetch = globalThis.fetch;
  let sent: SentTx[];
  let calls: { allowanceChecks: number };

  beforeEach(() => {
    TrustwareConfigStore.init({
      apiKey: "test-key",
      routes: { toChain: "8453", toToken: "USDC" },
    });
    sent = [];
    calls = { allowanceChecks: 0 };
    globalThis.fetch = stubFetch(calls) as typeof fetch;
    walletManager.attachWallet(makeFakeWallet(sent));
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  // The double-prompt bug: a caller (the swap hook) that has already run the
  // plan's approval flow calls sendRouteTransaction, whose own ensureApprovals
  // re-reads the allowance — and a stale read right after the approve
  // confirms makes it prompt for the same approval again. The caller must be
  // able to declare approvals handled so only one path ever owns them.
  it("skips its own approval pass when the caller declares approvals ensured", async () => {
    const hash = await sendRouteTransaction(makeBuild(), 8453, {
      approvalsEnsured: true,
    });

    assert.equal(hash.length, 66);
    assert.equal(
      calls.allowanceChecks,
      0,
      "must not re-read the allowance the caller just verified"
    );
    assert.equal(sent.length, 1, "only the main transaction may be sent");
    assert.equal(sent[0].to, ROUTER);
    assert.equal(sent[0].data, MAIN_TX_DATA);
  });

  // Callers that never ran an approval flow (deposit widget, runTopUp,
  // direct API users) still rely on sendRouteTransaction to grant the
  // plan's allowances itself.
  it("still ensures approvals itself when the caller gives no signal", async () => {
    const hash = await sendRouteTransaction(makeBuild(), 8453);

    assert.equal(hash.length, 66);
    assert.equal(calls.allowanceChecks, 1);
    assert.equal(sent.length, 2, "approve then main transaction");
    assert.equal(sent[0].to, TOKEN, "first tx is the ERC20 approve");
    assert.equal(sent[1].to, ROUTER);
    assert.equal(sent[1].data, MAIN_TX_DATA);
  });

  it("checks allowances on a direct EIP-1193 send with a route hint", async () => {
    await sendRouteTransaction({ ...makeBuild(), sponsorship: HINT });

    assert.equal(calls.allowanceChecks, 1);
    assert.deepEqual(
      sent.map((tx) => tx.to),
      [TOKEN, ROUTER]
    );
  });

  it("ignores even a legacy matching calldata hash and paymaster blob on wagmi", async () => {
    const sponsorship = {
      ...HINT,
      callDataHash: keccak256(MAIN_TX_DATA),
      paymasterAndData: "0x1234",
    };
    const transactions: { to: string }[] = [];
    walletManager.attachWallet({
      ecosystem: "evm",
      type: "wagmi",
      getAddress: async () => OWNER,
      getChainId: async () => 8453,
      switchChain: async () => {},
      sendTransaction: async (tx) => {
        transactions.push(tx);
        return { hash: "0x1234" };
      },
    });

    await sendRouteTransaction({ ...makeBuild(), sponsorship });

    assert.equal(calls.allowanceChecks, 1);
    assert.deepEqual(
      transactions.map((tx) => tx.to),
      [TOKEN, ROUTER]
    );
    assert.deepEqual(transactions[1], {
      to: ROUTER,
      data: MAIN_TX_DATA,
      value: 0n,
      chainId: 8453,
    });
  });

  // ensureApprovals puts the wallet on each approval's own chain. Checking
  // the route's chain only before that pass would sign the route on the
  // approval's chain instead.
  it("sends the route on its own chain after an approval on another", async () => {
    await sendRouteTransaction(makeBuild({ chainId: "1" }), 8453);

    assert.deepEqual(
      sent.map(({ to, chainId }) => ({ to, chainId })),
      [
        { to: TOKEN, chainId: 1 },
        { to: ROUTER, chainId: 8453 },
      ]
    );
  });

  // It used to skip the entry and send the route anyway, which then reverts
  // for want of an allowance.
  it("refuses an approval with no amount before sending anything", async () => {
    await assert.rejects(
      sendRouteTransaction(makeBuild({ amount: undefined }), 8453),
      {
        message: `Route approval 0 (spender ${SPENDER}) has no amount.`,
      }
    );
    assert.deepEqual(sent, []);
  });
});
