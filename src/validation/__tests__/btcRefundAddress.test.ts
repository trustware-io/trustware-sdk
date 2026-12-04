import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  validateBtcRefundAddress,
  validateRouteAddresses,
} from "src/validation/address";

const BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const EVM = "0x1111111111111111111111111111111111111111";
const SOL = "CA2Xkw6pfxMUdJnfN9AsP6ZaaGxbjHvPKTCY3Ptb6nJ4";

describe("validateBtcRefundAddress", () => {
  it("accepts a BTC deposit route with a BTC refund address", () => {
    assert.deepEqual(
      validateBtcRefundAddress({
        fromChain: "bitcoin",
        toChain: "evm",
        refundAddress: BTC,
      }),
      { isValid: true }
    );
  });

  for (const refundAddress of [undefined, "", "   "]) {
    it(`requires one on a BTC deposit route, given ${JSON.stringify(refundAddress)}`, () => {
      assert.deepEqual(
        validateBtcRefundAddress({
          fromChain: "bitcoin",
          toChain: "evm",
          refundAddress,
        }),
        {
          isValid: false,
          error: "Refund address is required for BTC deposit routes.",
        }
      );
    });
  }

  it("refuses a refund address that isn't a BTC address", () => {
    assert.deepEqual(
      validateBtcRefundAddress({
        fromChain: "bitcoin",
        toChain: "cosmos",
        refundAddress: EVM,
      }),
      {
        isValid: false,
        error:
          "Refund address: Bitcoin addresses must use native SegWit (bc1...) format.",
      }
    );
  });

  it("requires one on a BTC route named a deposit, whatever the destination", () => {
    assert.equal(
      validateBtcRefundAddress({
        fromChain: "bitcoin",
        toChain: "solana",
        direction: " Deposit ",
      }).isValid,
      false
    );
  });

  for (const [label, params] of [
    ["an EVM route", { fromChain: "evm", toChain: "evm" }],
    ["a Solana deposit", { fromChain: "solana", toChain: "evm" }],
    [
      "BTC to Solana, not a deposit",
      { fromChain: "bitcoin", toChain: "solana" },
    ],
    ["a route with no chains", {}],
  ] as const) {
    it(`asks nothing of ${label}`, () => {
      assert.deepEqual(validateBtcRefundAddress(params), { isValid: true });
    });
  }
});

describe("validateRouteAddresses keeps its verdicts", () => {
  it("still refuses a Solana sender on an EVM chain, for hosts that call it", () => {
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "evm",
        toChain: "solana",
        fromAddress: SOL,
        toAddress: SOL,
      }),
      {
        isValid: false,
        error:
          "From address: EVM addresses must be 0x-prefixed 20-byte hex strings.",
      }
    );
  });

  it("still requires the refund address on a BTC deposit route", () => {
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "bitcoin",
        toChain: "evm",
        fromAddress: BTC,
        toAddress: EVM,
      }),
      {
        isValid: false,
        error: "Refund address is required for BTC deposit routes.",
      }
    );
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "bitcoin",
        toChain: "evm",
        fromAddress: BTC,
        toAddress: EVM,
        refundAddress: BTC,
      }),
      { isValid: true }
    );
  });
});
