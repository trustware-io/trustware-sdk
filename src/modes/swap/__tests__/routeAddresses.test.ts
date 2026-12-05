import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { routeIsForAddresses } from "src/modes/swap/routeAddresses";

const EVM_A = "0x8867C472cee6598B6be3f1d4D1F8e77e79E8659b";
const EVM_B = "0x1111111111111111111111111111111111111111";
const SOL_A = "CA2Xkw6pfxMUdJnfN9AsP6ZaaGxbjHvPKTCY3Ptb6nJ4";
const SOL_B = "So11111111111111111111111111111111111111112";

describe("routeIsForAddresses", () => {
  it("accepts a route built for the current sender and recipient", () => {
    assert.equal(
      routeIsForAddresses(
        { fromAddress: EVM_A, toAddress: SOL_A },
        { fromAddress: EVM_A, toAddress: SOL_A }
      ),
      true
    );
    // A same-wallet swap sends and receives at one address.
    assert.equal(
      routeIsForAddresses(
        { fromAddress: EVM_A, toAddress: EVM_A },
        { fromAddress: EVM_A, toAddress: EVM_A }
      ),
      true
    );
  });

  it("refuses a route built for another recipient", () => {
    assert.equal(
      routeIsForAddresses(
        { fromAddress: EVM_A, toAddress: SOL_A },
        { fromAddress: EVM_A, toAddress: SOL_B }
      ),
      false
    );
  });

  it("refuses a route built for another sender", () => {
    assert.equal(
      routeIsForAddresses(
        { fromAddress: SOL_A, toAddress: SOL_A },
        { fromAddress: EVM_A, toAddress: SOL_A }
      ),
      false
    );
  });

  it("refuses a route whose sender and recipient are swapped", () => {
    assert.equal(
      routeIsForAddresses(
        { fromAddress: EVM_A, toAddress: EVM_B },
        { fromAddress: EVM_B, toAddress: EVM_A }
      ),
      false
    );
  });

  it("compares addresses exactly: a Base58 address is case-sensitive", () => {
    assert.equal(
      routeIsForAddresses(
        { fromAddress: EVM_A, toAddress: SOL_A },
        { fromAddress: EVM_A, toAddress: SOL_A.toLowerCase() }
      ),
      false
    );
  });
});
