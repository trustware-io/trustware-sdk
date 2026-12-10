import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import * as addressValidation from "src/validation/address";
import {
  validateAddressForChain,
  validateRouteAddresses,
} from "src/validation/address";

const BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const EVM = "0x1111111111111111111111111111111111111111";
const SOL = "CA2Xkw6pfxMUdJnfN9AsP6ZaaGxbjHvPKTCY3Ptb6nJ4";

describe("validateRouteAddresses, for hosts that check before building", () => {
  it("accepts an EVM route", () => {
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "evm",
        toChain: "evm",
        fromAddress: EVM,
        toAddress: EVM,
      }),
      { isValid: true }
    );
  });

  it("accepts a Solana sender paying into an EVM chain", () => {
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "solana",
        toChain: "evm",
        fromAddress: SOL,
        toAddress: EVM,
      }),
      { isValid: true }
    );
  });

  it("refuses a Solana sender on an EVM chain", () => {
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

  it("refuses an EVM recipient on Solana", () => {
    assert.deepEqual(
      validateRouteAddresses({
        fromChain: "evm",
        toChain: "solana",
        fromAddress: EVM,
        toAddress: EVM,
      }),
      {
        isValid: false,
        error: "To address: Solana addresses must be base58-encoded strings.",
      }
    );
  });
});

describe("the SDK validates no Bitcoin addresses", () => {
  it("exports no Bitcoin validator", () => {
    assert.deepEqual(
      Object.keys(addressValidation).filter((name) =>
        /btc|bitcoin/i.test(name)
      ),
      []
    );
  });

  for (const chain of ["bitcoin", "btc"]) {
    it(`has no verdict on an address for a "${chain}" chain`, () => {
      const unsupported = {
        isValid: false,
        error: "Unsupported or unknown chain type.",
      };
      assert.deepEqual(validateAddressForChain(BTC, chain), unsupported);
      assert.deepEqual(validateAddressForChain("garbage", chain), unsupported);
    });

    it(`has no verdict on a route from a "${chain}" chain, refund address or not`, () => {
      assert.deepEqual(
        validateRouteAddresses({
          fromChain: chain,
          toChain: "evm",
          fromAddress: BTC,
          toAddress: EVM,
        }),
        { isValid: false, error: "From address: Unsupported chain type." }
      );
    });
  }
});
