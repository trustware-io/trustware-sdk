import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "src/__tests__/seededRandom";
import { ResponseShapeError } from "src/core/wire";
import {
  extractFeeRequirement,
  fetchSuggestedUserOperationFees,
  isPaymasterUnavailable,
} from "../fee-utils";

describe("isPaymasterUnavailable", () => {
  it("returns false for null / non-objects", () => {
    assert.equal(isPaymasterUnavailable(null), false);
    assert.equal(isPaymasterUnavailable(undefined), false);
    assert.equal(isPaymasterUnavailable("string"), false);
    assert.equal(isPaymasterUnavailable(42), false);
  });

  it("returns true when code is PAYMASTER_UNAVAILABLE at top level", () => {
    assert.equal(
      isPaymasterUnavailable({ code: "PAYMASTER_UNAVAILABLE" }),
      true
    );
  });

  it("returns true when code is nested inside cause chain", () => {
    const err = {
      code: "SOME_OTHER_CODE",
      cause: {
        code: "ANOTHER_CODE",
        cause: { code: "PAYMASTER_UNAVAILABLE" },
      },
    };
    assert.equal(isPaymasterUnavailable(err), true);
  });

  it("returns false when no PAYMASTER_UNAVAILABLE in chain", () => {
    const err = {
      code: "NO_PAYMASTER",
      cause: { code: "SOMETHING_ELSE" },
    };
    assert.equal(isPaymasterUnavailable(err), false);
  });

  it("handles missing cause gracefully", () => {
    assert.equal(isPaymasterUnavailable({ code: "OTHER" }), false);
  });
});

describe("extractFeeRequirement", () => {
  it("returns null for null / non-objects", () => {
    assert.equal(extractFeeRequirement(null), null);
    assert.equal(extractFeeRequirement(undefined), null);
    assert.equal(extractFeeRequirement("oops"), null);
  });

  it("returns null when no matching error code is found", () => {
    assert.equal(
      extractFeeRequirement({ code: -32001, message: "unrelated" }),
      null
    );
    assert.equal(extractFeeRequirement({ code: -32602 }), null); // no data
    assert.equal(extractFeeRequirement({ code: -32602, data: {} }), null); // data but no currentMaxFee
  });

  describe("-32602 replacement underpriced", () => {
    it("parses currentMaxFee and currentMaxPriorityFee", () => {
      const err = {
        code: -32602,
        data: {
          currentMaxFee: "1000000000",
          currentMaxPriorityFee: "500000000",
        },
      };
      const req = extractFeeRequirement(err);
      assert.notEqual(req, null);
      assert.equal(req!.minFee, 1000000000n);
      assert.equal(req!.minPriorityFee, 500000000n);
      assert.equal(req!.isReplacement, true);
    });

    it("falls back to minFee for priority when currentMaxPriorityFee is absent", () => {
      const err = {
        code: -32602,
        data: { currentMaxFee: "2000000000" },
      };
      const req = extractFeeRequirement(err);
      assert.notEqual(req, null);
      assert.equal(req!.minFee, 2000000000n);
      assert.equal(req!.minPriorityFee, 2000000000n);
      assert.equal(req!.isReplacement, true);
    });
  });

  describe("-32000 precheck floor", () => {
    it("parses 'must be at least N' from message", () => {
      const err = {
        code: -32000,
        message:
          "precheck failed: maxFeePerGas is 8252770 but must be at least 34104859",
      };
      const req = extractFeeRequirement(err);
      assert.notEqual(req, null);
      assert.equal(req!.minFee, 34104859n);
      assert.equal(req!.minPriorityFee, 34104859n);
      assert.equal(req!.isReplacement, false);
    });

    it("returns null when message does not match pattern", () => {
      const err = { code: -32000, message: "something unrelated" };
      assert.equal(extractFeeRequirement(err), null);
    });
  });

  describe("cause chain traversal", () => {
    it("finds -32602 nested inside an outer wrapper error", () => {
      const err = {
        code: "OUTER",
        message: "wrapped",
        cause: {
          code: -32602,
          data: { currentMaxFee: "777", currentMaxPriorityFee: "333" },
        },
      };
      const req = extractFeeRequirement(err);
      assert.notEqual(req, null);
      assert.equal(req!.minFee, 777n);
      assert.equal(req!.isReplacement, true);
    });

    it("finds -32000 three levels deep", () => {
      const err = {
        cause: {
          cause: {
            code: -32000,
            message: "precheck must be at least 99999",
          },
        },
      };
      const req = extractFeeRequirement(err);
      assert.notEqual(req, null);
      assert.equal(req!.minFee, 99999n);
      assert.equal(req!.isReplacement, false);
    });
  });
});

describe("fetchSuggestedUserOperationFees", () => {
  /** Alchemy's answer on Base mainnet, read live on 2026-12-04. */
  const ALCHEMY_GAS_PRICE = {
    priorityFee: "0xf4240",
    baseFee: "0x4c4b40",
    blockNumber: "0x3f33993",
    suggested: { maxPriorityFeePerGas: "0x13d620", maxFeePerGas: "0xa52d28" },
  };

  const answering = (answer: unknown) => async () => answer;

  it("reads the suggested fees of Alchemy's answer, as they are", async () => {
    const calls: unknown[][] = [];
    const fees = await fetchSuggestedUserOperationFees(async (...args) => {
      calls.push(args);
      return ALCHEMY_GAS_PRICE;
    });

    assert.deepEqual(fees, {
      maxFeePerGas: 10_825_000n,
      maxPriorityFeePerGas: 1_300_000n,
    });
    assert.deepEqual(calls, [["rundler_getUserOperationGasPrice"]]);
  });

  it("reads the same fees when the answer spells the current fee as Rundler's docs do", async () => {
    const fees = await fetchSuggestedUserOperationFees(
      answering({
        currentPriorityFee: "0xf4240",
        baseFee: "0x4c4b40",
        blockNumber: "0x3f33993",
        suggested: ALCHEMY_GAS_PRICE.suggested,
      })
    );

    assert.deepEqual(fees, {
      maxFeePerGas: 10_825_000n,
      maxPriorityFeePerGas: 1_300_000n,
    });
  });

  it("accepts a priority fee of zero", async () => {
    const fees = await fetchSuggestedUserOperationFees(
      answering({
        suggested: { maxPriorityFeePerGas: "0x0", maxFeePerGas: "0x989680" },
      })
    );

    assert.deepEqual(fees, {
      maxFeePerGas: 10_000_000n,
      maxPriorityFeePerGas: 0n,
    });
  });

  it("reads every hex quantity up to 256 bits exactly", async () => {
    const random = mulberry32(0x5eed_2026);
    const randomFee = (): bigint => {
      let value = 0n;
      const words = Math.floor(random() * 9);
      for (let i = 0; i < words; i++) {
        value = (value << 32n) | BigInt(Math.floor(random() * 4294967296));
      }
      return value;
    };
    for (let i = 0; i < 500; i++) {
      const maxFeePerGas = randomFee();
      const maxPriorityFeePerGas = randomFee();
      const fees = await fetchSuggestedUserOperationFees(
        answering({
          suggested: {
            maxFeePerGas: `0x${maxFeePerGas.toString(16)}`,
            maxPriorityFeePerGas: `0x${maxPriorityFeePerGas.toString(16)}`,
          },
        })
      );
      assert.deepEqual(fees, { maxFeePerGas, maxPriorityFeePerGas });
    }
  });

  const tier = { maxFeePerGas: "0xa52d28", maxPriorityFeePerGas: "0x13d620" };
  const unrecognised: { name: string; answer: unknown; message: string }[] = [
    {
      name: "the fast/standard/slow tiers the SDK used to read",
      answer: { slow: tier, standard: tier, fast: tier },
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received {"slow":{"maxFeePerGas":"0xa52d28","maxPriorityFeePerGas":"0x13d620"},"standard":{"maxFeePerGas":"0xa52d28","maxPrior...',
    },
    {
      name: "null",
      answer: null,
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received null',
    },
    {
      name: "no answer",
      answer: undefined,
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received nothing (missing)',
    },
    {
      name: "a bare fee",
      answer: "0xa52d28",
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received "0xa52d28"',
    },
    {
      name: "a list",
      answer: [ALCHEMY_GAS_PRICE],
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received [{"priorityFee":"0xf4240","baseFee":"0x4c4b40","blockNumber":"0x3f33993","suggested":{"maxPriorityFeePerGas":"0x13d62...',
    },
    {
      name: "the current fees without the suggested ones",
      answer: { priorityFee: "0xf4240", baseFee: "0x4c4b40" },
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received {"priorityFee":"0xf4240","baseFee":"0x4c4b40"}',
    },
    {
      name: "a suggested fee that is not an object",
      answer: { suggested: "0xa52d28" },
      message:
        'rundler_getUserOperationGasPrice: field "result" must be an object with a "suggested" object, received {"suggested":"0xa52d28"}',
    },
    {
      name: "no suggested maxFeePerGas",
      answer: { suggested: { maxPriorityFeePerGas: "0x13d620" } },
      message:
        'rundler_getUserOperationGasPrice: field "suggested.maxFeePerGas" must be a 0x-prefixed hex quantity, received nothing (missing)',
    },
    {
      name: "no suggested maxPriorityFeePerGas",
      answer: { suggested: { maxFeePerGas: "0xa52d28" } },
      message:
        'rundler_getUserOperationGasPrice: field "suggested.maxPriorityFeePerGas" must be a 0x-prefixed hex quantity, received nothing (missing)',
    },
    {
      name: "a fee sent as a number",
      answer: {
        suggested: { maxFeePerGas: 10825000, maxPriorityFeePerGas: "0x13d620" },
      },
      message:
        'rundler_getUserOperationGasPrice: field "suggested.maxFeePerGas" must be a 0x-prefixed hex quantity, received 10825000',
    },
    {
      name: "a fee sent in decimal",
      answer: {
        suggested: {
          maxFeePerGas: "0xa52d28",
          maxPriorityFeePerGas: "1300000",
        },
      },
      message:
        'rundler_getUserOperationGasPrice: field "suggested.maxPriorityFeePerGas" must be a 0x-prefixed hex quantity, received "1300000"',
    },
    ...["0x", "", "0xg1", "0x0a", "0XA52D28", "-0x1", " 0x1", "0x1 "].map(
      (maxFeePerGas) => ({
        name: `a maxFeePerGas of ${JSON.stringify(maxFeePerGas)}`,
        answer: { suggested: { maxFeePerGas, maxPriorityFeePerGas: "0x1" } },
        message: `rundler_getUserOperationGasPrice: field "suggested.maxFeePerGas" must be a 0x-prefixed hex quantity, received ${JSON.stringify(maxFeePerGas)}`,
      })
    ),
  ];

  for (const { name, answer, message } of unrecognised) {
    it(`refuses ${name}`, async () => {
      await assert.rejects(
        fetchSuggestedUserOperationFees(answering(answer)),
        (err: unknown) => {
          assert.ok(err instanceof ResponseShapeError);
          assert.equal(err.message, message);
          assert.equal(err.source, "rundler_getUserOperationGasPrice");
          return true;
        }
      );
    });
  }

  it("fails, naming the method, when the bundler can't be asked", async () => {
    const transportFailure = new TypeError("fetch failed");

    await assert.rejects(
      fetchSuggestedUserOperationFees(async () => {
        throw transportFailure;
      }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal(
          err.message,
          "rundler_getUserOperationGasPrice failed: fetch failed"
        );
        assert.equal(err.cause, transportFailure);
        return true;
      }
    );
  });
});
