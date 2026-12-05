import type { DetectedWallet, WalletId } from "../types";

/**
 * Wallet apps that hold an account on both chain families. Each is two
 * entries in `WALLETS`, one per family, and this pairs them. A wallet with
 * no entry here has no companion.
 */
const COMPANION_WALLET_IDS: ReadonlyMap<string, WalletId> = new Map<
  WalletId,
  WalletId
>([
  ["phantom-solana", "phantom-evm"],
  ["phantom-evm", "phantom-solana"],
  ["metamask-solana", "metamask"],
  ["metamask", "metamask-solana"],
]);

/** The chain family a companion can serve. A "multi" entry is never one. */
export type CompanionFamily = "evm" | "solana";

export type CompanionWallet = {
  wallet: DetectedWallet;
  family: CompanionFamily;
};

/**
 * The same app's account on the other chain family, when the browser
 * exposes it. Null when the connected wallet has no pair, or its pair was
 * not detected.
 */
export function findCompanionWallet(
  connectedWalletId: string | null,
  detected: readonly DetectedWallet[]
): CompanionWallet | null {
  if (!connectedWalletId) return null;
  const companionId = COMPANION_WALLET_IDS.get(connectedWalletId);
  if (!companionId) return null;
  const wallet = detected.find(
    (candidate) => candidate.meta.id === companionId && candidate.provider
  );
  if (!wallet) return null;
  const family = wallet.meta.ecosystem;
  if (family !== "evm" && family !== "solana") {
    throw new Error(
      `Companion wallet "${wallet.meta.id}" of "${connectedWalletId}" has ecosystem "${family}", expected "evm" or "solana"`
    );
  }
  return { wallet, family };
}

/**
 * The companion of a connection, read from one consistent view of it: the
 * manager's own fields, or one snapshot. Only a connected extension wallet
 * has one.
 */
export function companionOfConnection(
  connection: {
    isConnected: boolean;
    connectedVia: string | null;
    connectedWalletId: string | null;
  },
  detected: readonly DetectedWallet[]
): CompanionWallet | null {
  if (!connection.isConnected || connection.connectedVia !== "extension") {
    return null;
  }
  return findCompanionWallet(connection.connectedWalletId, detected);
}

/** What the connected wallet's companion does for a swap between two chains. */
export type CompanionRole =
  /** The sell chain is the companion's family: it must become the connected wallet. */
  | "sends"
  /** The connected wallet sends, and the buy chain is the companion's family. */
  | "receives"
  | "unused";

export function companionRole(params: {
  walletFamily: CompanionFamily | null;
  companionFamily: CompanionFamily | null;
  fromFamily: string | undefined;
  toFamily: string | undefined;
}): CompanionRole {
  const { walletFamily, companionFamily, fromFamily, toFamily } = params;
  if (!walletFamily || !companionFamily || !fromFamily) return "unused";
  if (companionFamily === walletFamily) {
    throw new Error(
      `A companion wallet must be on the other chain family, but both are "${walletFamily}"`
    );
  }
  if (fromFamily === companionFamily) return "sends";
  if (fromFamily === walletFamily && toFamily === companionFamily) {
    return "receives";
  }
  return "unused";
}
