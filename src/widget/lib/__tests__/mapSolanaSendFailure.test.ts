import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { mapError, type MappedError } from "src/widget/lib/mapError";
import { mapTransactionError } from "src/widget/hooks/useTransactionSubmit";
import { mapTxError } from "src/modes/swap/hooks/useSwapExecution";

// A base58 signature can spell the words the substring rules look for.
const SIGNATURE =
  "4rpcgas9timeout2network3chain5Ah8mcvpT1TzqT7fNdxjBv7cDPNkS7QzfYEb8sRVbRZjVvJ";

const NOT_ENOUGH_SOL: MappedError = {
  category: "insufficient_funds",
  title: "Not Enough SOL",
  message:
    "Your wallet doesn't have enough SOL to cover this transaction's network fee and rent. Nothing was sent.",
};
const NOT_SENT: MappedError = {
  category: "transaction_failed",
  title: "Transaction Not Sent",
  message:
    "Solana's simulation rejected this transaction, so nothing was sent. Try again, or try a different amount or token.",
};
const SEND_FAILED: MappedError = {
  category: "transaction_failed",
  title: "Transaction Not Sent",
  message: "The transaction couldn't be sent to Solana. Try again in a moment.",
};
const FAILED_ON_CHAIN: MappedError = {
  category: "transaction_failed",
  title: "Transaction Failed",
  message:
    "The transaction ran on Solana and failed, so the swap didn't happen. Only the network fee was charged. Try again.",
};
const EXPIRED: MappedError = {
  category: "transaction_failed",
  title: "Transaction Expired",
  message:
    "Solana never included the transaction before it expired, so nothing happened and no fee was charged. Try again.",
};

const CASES: [string, string, MappedError][] = [
  [
    "a first send refused for lamports",
    `Solana transaction ${SIGNATURE} was not sent: Failed to broadcast Solana transaction: Transaction simulation failed: insufficient lamports 1830240, need 2039280.`,
    NOT_ENOUGH_SOL,
  ],
  [
    "a first send refused for funds",
    `Solana transaction ${SIGNATURE} was not sent: Failed to broadcast Solana transaction: Transaction simulation failed: Insufficient funds for fee.`,
    NOT_ENOUGH_SOL,
  ],
  [
    "a first send refused for another reason",
    `Solana transaction ${SIGNATURE} was not sent: Failed to broadcast Solana transaction: Transaction simulation failed: Attempt to debit an account but found no record of a prior credit..`,
    NOT_SENT,
  ],
  [
    "a first send refused in words a wallet rejection uses",
    `Solana transaction ${SIGNATURE} was not sent: Failed to broadcast Solana transaction: Transaction simulation failed: order cancelled, user rejected the request.`,
    NOT_SENT,
  ],
  [
    "a first send that got no answer",
    `Solana transaction ${SIGNATURE} was not sent: Failed to fetch.`,
    SEND_FAILED,
  ],
  [
    "a first send no RPC took",
    `Solana transaction ${SIGNATURE} was not sent: Failed to broadcast Solana transaction: all endpoints refused the connection.`,
    SEND_FAILED,
  ],
  [
    "a transaction that landed with an error naming a cancellation",
    `Solana transaction ${SIGNATURE} failed on chain: {"InstructionError":[1,"OrderCancelledByUser"]}.`,
    FAILED_ON_CHAIN,
  ],
  [
    "a transaction that landed with an error",
    `Solana transaction ${SIGNATURE} failed on chain: {"InstructionError":[2,{"Custom":6001}]}.`,
    FAILED_ON_CHAIN,
  ],
  [
    "a transaction that expired before inclusion",
    `Solana transaction ${SIGNATURE} expired before inclusion: its blockhash 9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin is no longer valid and the network never included it.`,
    EXPIRED,
  ],
];

describe("mapError on the Solana send loop's failures", () => {
  for (const [label, message, expected] of CASES) {
    it(`maps ${label}`, () => {
      assert.deepEqual(mapError(new Error(message)), expected);
    });

    it(`keeps ${label} whole through deposit's mapTransactionError`, () => {
      assert.equal(mapTransactionError(new Error(message)), message);
      assert.deepEqual(
        mapError(mapTransactionError(new Error(message))),
        expected
      );
    });

    it(`keeps ${label} whole through swap's mapTxError`, () => {
      assert.equal(mapTxError(new Error(message)), message);
      assert.deepEqual(mapError(mapTxError(new Error(message))), expected);
    });

    it(`maps its own message for ${label} the same way again`, () => {
      assert.deepEqual(mapError(mapError(message).message), expected);
    });
  }
});
