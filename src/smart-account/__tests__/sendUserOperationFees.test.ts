import { strict as assert } from "node:assert";
import { afterEach, beforeEach, describe, it } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { TrustwareConfigStore } from "src/config/store";
import { ResponseShapeError } from "src/core/wire";
import { createTrustwareSmartAccountClient } from "src/smart-account/client";
import { sendRouteAsUserOperation } from "src/smart-account/send";
import type { BuildRouteResult } from "src/types";

// These tests run the real Account Kit client against a fake wallet and a
// fake Trustware backend, and read the fees off the eth_sendUserOperation
// request the bundler proxy receives.

const API = "https://api.trustware.io/api/v2";
const BUNDLER_URL = `${API}/bundler/send-user-operation`;
const PAYMASTER_URL = `${API}/paymaster/sponsor-calldata`;
const INTENT = "intent-sponsored";
const RECEIPT_URL = `${API}/route-intent/${INTENT}/receipt`;

const CHAIN_ID = 8453;
const BASE = {
  id: CHAIN_ID,
  name: "Base",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [] as unknown as readonly [string] } },
};
const OWNER = privateKeyToAccount(`0x${"11".repeat(32)}`);
const PAYMASTER = "0x00000000000000000000000000000000000000bb";
const ROUTER = "0x3333333333333333333333333333333333333333";
const NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const USER_OP_HASH = `0x${"5".repeat(64)}`;
const BUNDLE_TX = `0x${"6".repeat(64)}`;
const SPONSORSHIP_REQUEST = "8d1f1f39-2a9c-4f0e-9d55-7d6b1c0e2f11";

/** Alchemy's answer on Base mainnet, read live on 2026-12-04. */
const ALCHEMY_GAS_PRICE = {
  priorityFee: "0xf4240",
  baseFee: "0x4c4b40",
  blockNumber: "0x3f33993",
  suggested: { maxPriorityFeePerGas: "0x13d620", maxFeePerGas: "0xa52d28" },
};
const SUGGESTED_MAX_FEE = "0xa52d28"; // 10,825,000 wei
const SUGGESTED_PRIORITY_FEE = "0x13d620"; // 1,300,000 wei

// The chain as it stood for that answer: base fee 5,000,000 wei, priority
// fee 1,000,000 wei. Account Kit's own estimate from these is 7,000,000 /
// 1,000,000, the fees of the operation that sat unbundled on staging.
const CHAIN_BASE_FEE = "0x4c4b40";
const CHAIN_PRIORITY_FEE = "0xf4240";
const ACCOUNT_KIT_MAX_FEE = "0x6acfc0"; // 7,000,000 wei

const ROUTE: BuildRouteResult = {
  intentId: INTENT,
  txReq: { to: ROUTER, data: "0xabcdef", value: "1000" },
  actions: [],
  finalExchangeRate: {},
  route: undefined,
  sponsorship: {
    paymaster: PAYMASTER,
    entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
    chainId: String(CHAIN_ID),
  },
  expiresAt: new Date("2099-01-01T00:00:00Z"),
  serverClockOffsetMs: 0,
};

type RpcError = { code: number; message: string; data?: unknown };
type RpcReply = { result: unknown } | { error: RpcError };
type SentFees = { maxFeePerGas: string; maxPriorityFeePerGas: string };

const realFetch = globalThis.fetch;
const realDebug = console.debug;

describe("sendRouteAsUserOperation fees and sponsorship", () => {
  /** Every bundler method the SDK called, in order. */
  let bundlerCalls: string[];
  /** The fees of each eth_sendUserOperation, in order. */
  let sentFees: SentFees[];
  let paymasterStatuses: number[];
  let paymasterCalls: number;
  let requestId: string | undefined;
  let sponsorshipRequest: Record<string, string>;
  let submittedOp: Record<string, string>;
  let receiptBody: unknown;
  let gasPrice: () => RpcReply;
  let sendUserOperation: (attempt: number) => RpcReply;

  async function bundlerReply(
    method: string,
    params: unknown[]
  ): Promise<RpcReply> {
    switch (method) {
      case "eth_chainId":
        return { result: `0x${CHAIN_ID.toString(16)}` };
      case "eth_getCode":
        return { result: "0x60" };
      case "eth_call":
        // The entry point's nonce for the account.
        return { result: `0x${"0".repeat(63)}8` };
      case "eth_getBlockByNumber":
        return {
          result: {
            number: "0x3f33993",
            hash: `0x${"7".repeat(64)}`,
            baseFeePerGas: CHAIN_BASE_FEE,
            timestamp: "0x1",
            gasLimit: "0x1c9c380",
            gasUsed: "0x0",
            transactions: [],
          },
        };
      case "eth_maxPriorityFeePerGas":
      case "rundler_maxPriorityFeePerGas":
        return { result: CHAIN_PRIORITY_FEE };
      case "eth_estimateUserOperationGas":
        return {
          result: {
            preVerificationGas: "0xc350",
            verificationGasLimit: "0x186a0",
            callGasLimit: "0x186a0",
            paymasterVerificationGasLimit: "0x186a0",
          },
        };
      case "rundler_getUserOperationGasPrice":
        assert.deepEqual(params, []);
        return gasPrice();
      case "eth_sendUserOperation": {
        submittedOp = params[0] as Record<string, string>;
        sentFees.push({
          maxFeePerGas: submittedOp.maxFeePerGas,
          maxPriorityFeePerGas: submittedOp.maxPriorityFeePerGas,
        });
        return sendUserOperation(sentFees.length);
      }
      case "eth_getUserOperationReceipt":
        return { result: { receipt: { transactionHash: BUNDLE_TX } } };
      default:
        throw new Error(`Unexpected bundler method "${method}"`);
    }
  }

  const walletRequest = async (args: {
    method: string;
    params?: object | unknown[];
  }): Promise<unknown> => {
    switch (args.method) {
      case "eth_accounts":
        return [OWNER.address];
      case "eth_chainId":
        return `0x${CHAIN_ID.toString(16)}`;
      case "eth_getCode":
        return "0x60";
      case "personal_sign": {
        const [message] = args.params as [`0x${string}`];
        return OWNER.signMessage({ message: { raw: message } });
      }
      default:
        throw new Error(`Unexpected wallet method "${args.method}"`);
    }
  };

  const send = () =>
    sendRouteAsUserOperation({
      route: ROUTE,
      fromToken: NATIVE,
      fromAmountWei: 1000n,
      eoaAddress: OWNER.address,
      chainId: CHAIN_ID,
      viemChain: BASE,
      eip1193Request: walletRequest,
    });

  beforeEach(() => {
    TrustwareConfigStore.init({
      apiKey: "test-key",
      routes: { toChain: "8453", toToken: "USDC" },
    });
    bundlerCalls = [];
    sentFees = [];
    paymasterStatuses = [];
    paymasterCalls = 0;
    requestId = SPONSORSHIP_REQUEST;
    sponsorshipRequest = {};
    submittedOp = {};
    receiptBody = undefined;
    gasPrice = () => ({ result: ALCHEMY_GAS_PRICE });
    sendUserOperation = () => ({ result: USER_OP_HASH });
    console.debug = () => {};

    globalThis.fetch = (async (url: string, init: RequestInit) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200 });
      if (url === BUNDLER_URL) {
        const { method, params } = JSON.parse(String(init.body)) as {
          method: string;
          params: unknown[];
        };
        bundlerCalls.push(method);
        return json({
          jsonrpc: "2.0",
          id: 1,
          ...(await bundlerReply(method, params)),
        });
      }
      if (url === PAYMASTER_URL) {
        assert.equal(init.method, "POST");
        paymasterCalls += 1;
        sponsorshipRequest = JSON.parse(String(init.body));
        const status = paymasterStatuses.shift() ?? 200;
        if (status !== 200) {
          return new Response(JSON.stringify({ error: "sign timeout" }), {
            status,
          });
        }
        return json({
          data: {
            requestId,
            paymasterAndData: `0x${PAYMASTER.slice(2)}${"0".repeat(27)}186a0${"0".repeat(28)}c350${"ab".repeat(544)}`,
          },
        });
      }
      if (url === RECEIPT_URL) {
        receiptBody = JSON.parse(String(init.body));
        return json({
          data: { ok: true, transactionId: "tx-1", sourceTxHash: BUNDLE_TX },
        });
      }
      throw new Error(`Unexpected request to ${url}`);
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
    console.debug = realDebug;
  });

  const gasPriceCalls = () =>
    bundlerCalls.filter((m) => m === "rundler_getUserOperationGasPrice").length;

  it("requests sponsorship for the wrapped UserOp and commits the signing request ID", async () => {
    const result = await send();

    assert.equal(paymasterCalls, 1);
    assert.equal(sponsorshipRequest.chainId, String(CHAIN_ID));
    assert.equal(sponsorshipRequest.sender, submittedOp.sender);
    assert.notEqual(
      submittedOp.sender.toLowerCase(),
      OWNER.address.toLowerCase()
    );
    assert.equal(sponsorshipRequest.userOpCallData, submittedOp.callData);
    assert.notEqual(submittedOp.callData, ROUTE.txReq.data);
    assert.ok(submittedOp.callData.includes(ROUTE.txReq.data.slice(2)));
    assert.ok(BigInt(sponsorshipRequest.maxCostWei) > 0n);
    assert.equal(submittedOp.paymaster, PAYMASTER);
    assert.equal(submittedOp.paymasterData, `0x${"ab".repeat(544)}`);
    assert.deepEqual(await result.receiptDelivery, { kind: "recorded" });
    assert.deepEqual(receiptBody, {
      userOpHash: USER_OP_HASH,
      sponsorshipRequestId: SPONSORSHIP_REQUEST,
      eoaAddress: OWNER.address.toLowerCase(),
    });
  });

  it("sends no UserOp when the paymaster declines an eligible route", async () => {
    paymasterStatuses = [404];

    await assert.rejects(send(), { code: "NO_PAYMASTER" });
    assert.equal(paymasterCalls, 1);
    assert.deepEqual(sentFees, []);
    assert.equal(receiptBody, undefined);
  });

  it("refuses a signature without the request ID required for the receipt", async () => {
    requestId = undefined;

    await assert.rejects(send(), { code: "PAYMASTER_RESPONSE_INVALID" });
    assert.equal(paymasterCalls, 1);
    assert.deepEqual(sentFees, []);
    assert.equal(receiptBody, undefined);
  });

  it("prices the first user operation at Alchemy's suggested fees, not Account Kit's estimate", async () => {
    const result = await send();

    assert.deepEqual(sentFees, [
      {
        maxFeePerGas: SUGGESTED_MAX_FEE,
        maxPriorityFeePerGas: SUGGESTED_PRIORITY_FEE,
      },
    ]);
    assert.equal(gasPriceCalls(), 1);
    assert.equal(result.userOpHash, USER_OP_HASH);
    assert.equal(result.txHash, BUNDLE_TX);
    assert.deepEqual(await result.receiptDelivery, { kind: "recorded" });
  });

  it("shows Account Kit pricing the same operation at the fees that sat unbundled, when given none", async () => {
    const { client } = await createTrustwareSmartAccountClient(
      OWNER.address,
      CHAIN_ID,
      BASE,
      walletRequest,
      PAYMASTER
    );

    // The same client, sent with no fees given: Account Kit prices it.
    await client.sendUserOperation({
      uo: { target: ROUTER, data: "0xabcdef", value: 1000n },
    });

    assert.deepEqual(sentFees, [
      {
        maxFeePerGas: ACCOUNT_KIT_MAX_FEE,
        maxPriorityFeePerGas: CHAIN_PRIORITY_FEE,
      },
    ]);
    assert.equal(gasPriceCalls(), 0);
  });

  it("sends nothing when the gas price answer is in the old tier shape", async () => {
    const tier = { maxFeePerGas: "0xa52d28", maxPriorityFeePerGas: "0x13d620" };
    gasPrice = () => ({ result: { slow: tier, standard: tier, fast: tier } });

    await assert.rejects(send(), (err: unknown) => {
      assert.ok(err instanceof ResponseShapeError);
      assert.equal(
        err.message,
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received {"slow":{"maxFeePerGas":"0xa52d28","maxPriorityFeePerGas":"0x13d620"},"standard":{"maxFeePerGas":"0xa52d28","maxPrior...'
      );
      return true;
    });
    assert.deepEqual(sentFees, []);
    assert.equal(paymasterCalls, 0);
    assert.equal(bundlerCalls.includes("eth_estimateUserOperationGas"), false);
  });

  it("sends nothing when the bundler refuses the gas price call", async () => {
    gasPrice = () => ({ error: { code: -32601, message: "Method not found" } });

    await assert.rejects(send(), (err: unknown) => {
      assert.ok(err instanceof Error);
      // viem wraps the proxy's error; its text names viem's version.
      const refusal = err.cause as Error & { code: number; details: string };
      assert.equal(refusal.code, -32601);
      assert.equal(refusal.details, "Method not found");
      assert.equal(
        err.message,
        `rundler_getUserOperationGasPrice failed: ${refusal.message}`
      );
      return true;
    });
    assert.deepEqual(sentFees, []);
    assert.equal(paymasterCalls, 0);
    assert.equal(bundlerCalls.includes("eth_estimateUserOperationGas"), false);
  });

  it("bumps a replacement to 112% of the fees the bundler reports, without asking for the gas price again", async () => {
    sendUserOperation = (attempt) =>
      attempt === 1
        ? {
            error: {
              code: -32602,
              message: "replacement underpriced",
              data: {
                currentMaxFee: "0xa52d28",
                currentMaxPriorityFee: "0x13d620",
              },
            },
          }
        : { result: USER_OP_HASH };

    const result = await send();

    assert.deepEqual(sentFees, [
      {
        maxFeePerGas: SUGGESTED_MAX_FEE,
        maxPriorityFeePerGas: SUGGESTED_PRIORITY_FEE,
      },
      // 10,825,000 * 112 / 100 and 1,300,000 * 112 / 100
      { maxFeePerGas: "0xb8ff60", maxPriorityFeePerGas: "0x163780" },
    ]);
    assert.equal(gasPriceCalls(), 1);
    assert.equal(result.userOpHash, USER_OP_HASH);
  });

  it("asks for the gas price again after the paymaster was unavailable", async () => {
    paymasterStatuses = [503];
    const later = {
      ...ALCHEMY_GAS_PRICE,
      suggested: { maxPriorityFeePerGas: "0x16e360", maxFeePerGas: "0xb71b00" },
    };
    const answers = [ALCHEMY_GAS_PRICE, later];
    gasPrice = () => ({ result: answers.shift() });

    const result = await send();

    assert.deepEqual(sentFees, [
      { maxFeePerGas: "0xb71b00", maxPriorityFeePerGas: "0x16e360" },
    ]);
    assert.equal(gasPriceCalls(), 2);
    assert.equal(paymasterCalls, 2);
    assert.equal(result.userOpHash, USER_OP_HASH);
  });

  it("sends nothing when the gas price can't be read after the paymaster was unavailable", async () => {
    paymasterStatuses = [503];
    const answers: RpcReply[] = [
      { result: ALCHEMY_GAS_PRICE },
      { result: { priorityFee: "0xf4240", baseFee: "0x4c4b40" } },
    ];
    gasPrice = () => {
      const answer = answers.shift();
      assert.ok(answer, "the gas price was asked for a third time");
      return answer;
    };

    await assert.rejects(send(), (err: unknown) => {
      assert.ok(err instanceof ResponseShapeError);
      assert.equal(
        err.message,
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received {"priorityFee":"0xf4240","baseFee":"0x4c4b40"}'
      );
      return true;
    });
    assert.deepEqual(sentFees, []);
    assert.equal(gasPriceCalls(), 2);
    assert.equal(paymasterCalls, 1);
  });
});
