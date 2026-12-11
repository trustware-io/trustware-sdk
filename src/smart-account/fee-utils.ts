import {
  ResponseShapeError,
  isWireObject,
  type WireObject,
} from "../core/wire";

/** A JSON-RPC call to the bundler, through the backend's proxy. */
export type BundlerRequest = (
  method: string,
  params?: unknown[]
) => Promise<unknown>;

/** The two EIP-1559 fees of a user operation, in wei. */
export type UserOperationFees = {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
};

const GAS_PRICE_METHOD = "rundler_getUserOperationGasPrice";

// A JSON-RPC quantity: hex with no leading zeros, "0x0" for zero.
const HEX_QUANTITY = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;

function requireHexQuantity(suggested: WireObject, key: string): bigint {
  const value = suggested[key];
  if (typeof value !== "string" || !HEX_QUANTITY.test(value)) {
    throw new ResponseShapeError(
      GAS_PRICE_METHOD,
      `suggested.${key}`,
      "a 0x-prefixed hex quantity",
      value
    );
  }
  return BigInt(value);
}

/**
 * The fees the bundler suggests for a user operation sent now, used as
 * they are. Rundler documents `suggested` as the base fee it requires plus
 * 50%, plus the priority fee it requires plus 30%. Alchemy asks for a base
 * fee buffer of at least 27% and recommends 50%, so `suggested` already
 * clears the minimum with room for the base fee to rise. A multiplier here
 * would only raise the cost the paymaster is asked to cover.
 *
 * An answer in any other shape throws `ResponseShapeError`, and a call
 * that fails throws. Neither is replaced by another estimate: Account
 * Kit's own, the one at hand, is below the bundler's minimum on Base.
 */
export async function fetchSuggestedUserOperationFees(
  bundlerRequest: BundlerRequest
): Promise<UserOperationFees> {
  let answer: unknown;
  try {
    answer = await bundlerRequest(GAS_PRICE_METHOD);
  } catch (err) {
    throw Object.assign(
      new Error(
        `${GAS_PRICE_METHOD} failed: ${err instanceof Error ? err.message : String(err)}`
      ),
      { cause: err }
    );
  }
  const suggested = isWireObject(answer) ? answer.suggested : undefined;
  if (!isWireObject(suggested)) {
    throw new ResponseShapeError(
      GAS_PRICE_METHOD,
      "result",
      'an object with a "suggested" object',
      answer
    );
  }
  return {
    maxFeePerGas: requireHexQuantity(suggested, "maxFeePerGas"),
    maxPriorityFeePerGas: requireHexQuantity(suggested, "maxPriorityFeePerGas"),
  };
}

export type FeeRequirement = {
  minFee: bigint;
  minPriorityFee: bigint;
  // true  → -32602 replacement underpriced: bundler requires >110% of stuck op's fee
  // false → -32000 precheck floor: reported value IS the exact minimum
  isReplacement: boolean;
};

const CAUSE_CHAIN_LIMIT = 50;

function safeBigInt(value: string, fallback: bigint): bigint {
  try {
    return BigInt(value);
  } catch {
    return fallback;
  }
}

// Walks the cause chain looking for PAYMASTER_UNAVAILABLE, which means the backend's
// sign pipeline had a transient failure — distinct from NO_PAYMASTER (non-retryable).
export function isPaymasterUnavailable(err: unknown): boolean {
  let current = err;
  for (let depth = 0; depth < CAUSE_CHAIN_LIMIT; depth++) {
    if (!current || typeof current !== "object") return false;
    const e = current as { code?: unknown; cause?: unknown };
    if (e.code === "PAYMASTER_UNAVAILABLE") return true;
    current = e.cause;
  }
  return false;
}

// Account Kit wraps bundler errors inside SmartAccountUserOperationExecutionError.
// Walk the full cause chain to find a fee requirement from:
//   -32602 "replacement underpriced" — data.currentMaxFee / data.currentMaxPriorityFee
//   -32000 "precheck failed: maxFeePerGas must be at least Y" — parse Y from message
export function extractFeeRequirement(err: unknown): FeeRequirement | null {
  let current = err;
  for (let depth = 0; depth < CAUSE_CHAIN_LIMIT; depth++) {
    if (!current || typeof current !== "object") return null;
    const e = current as {
      code?: unknown;
      message?: unknown;
      data?: unknown;
      cause?: unknown;
    };

    if (e.code === -32602 && e.data && typeof e.data === "object") {
      const d = e.data as Record<string, unknown>;
      if (typeof d.currentMaxFee === "string") {
        try {
          const fee = BigInt(d.currentMaxFee);
          const priority =
            typeof d.currentMaxPriorityFee === "string"
              ? safeBigInt(d.currentMaxPriorityFee, fee)
              : fee;
          return { minFee: fee, minPriorityFee: priority, isReplacement: true };
        } catch {
          /* malformed fee string — fall through to cause chain */
        }
      }
    }

    if (e.code === -32000 && typeof e.message === "string") {
      const m = (e.message as string).match(/must be at least (\d+)/);
      if (m) {
        try {
          const fee = BigInt(m[1]);
          return { minFee: fee, minPriorityFee: fee, isReplacement: false };
        } catch {
          /* malformed fee string — fall through to cause chain */
        }
      }
    }

    current = e.cause;
  }
  return null;
}
