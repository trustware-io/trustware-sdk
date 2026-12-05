import type { DetectedWallet, WalletId, WalletInterFaceAPI } from "../types";
import { toWalletInterfaceFromDetected } from "./adapters";
import { connectDetectedWallet } from "./connect";
import { replaceConnectedExtensionWallet, walletManager } from "./manager";

// Nothing in this module is public API: no barrel re-exports it, and
// `walletManager` has no companion member (CLAUDE.md, "A wallet app with an
// account on both chain families uses both").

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

/** How a switch to the connected wallet's companion ended. */
export type CompanionSwitch =
  | { kind: "switched"; wallet: WalletInterFaceAPI }
  /** The connected wallet has no companion in this browser. */
  | { kind: "no_companion" }
  /** The wallet refused or failed; the first wallet is still connected. */
  | { kind: "refused"; walletName: string; message: string }
  /**
   * The connection changed while the companion was connecting (the user
   * disconnected, or connected another wallet). Nothing was replaced.
   */
  | { kind: "superseded"; walletName: string };

/** The companion's address, read without connecting it in the wallet's place. */
export type CompanionAddress =
  | { kind: "address"; address: string }
  | { kind: "no_companion" }
  | { kind: "refused"; walletName: string; message: string };

/** The connected wallet's companion. Only an extension wallet has one. */
export function connectedCompanion(): CompanionWallet | null {
  return companionOfConnection(walletManager, walletManager.detected);
}

/**
 * Connect the companion in the connected wallet's place. The companion is
 * connected first, so a refusal leaves the first wallet connected.
 */
export async function switchToCompanion(): Promise<CompanionSwitch> {
  const companion = connectedCompanion();
  if (!companion) return { kind: "no_companion" };
  const target = companion.wallet;
  const walletName = target.meta.name;
  // The wallet the companion is to replace. The user can disconnect or
  // connect another one while the companion's prompt is open.
  const replacedWallet = walletManager.wallet;

  let api: WalletInterFaceAPI;
  try {
    const connected = await connectDetectedWallet(target);
    if (!connected.api) {
      return {
        kind: "refused",
        walletName,
        message: connected.error ?? `${walletName} did not connect.`,
      };
    }
    api = connected.api;
  } catch (error) {
    return {
      kind: "refused",
      walletName,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  if (walletManager.wallet !== replacedWallet) {
    return { kind: "superseded", walletName };
  }
  await replaceConnectedExtensionWallet(target, api);
  return { kind: "switched", wallet: api };
}

/**
 * The companion's address, for a receive address on its chain family. The
 * connected wallet stays connected. The wallet may ask the user to share
 * the account.
 */
export async function companionAddress(): Promise<CompanionAddress> {
  const companion = connectedCompanion();
  if (!companion) return { kind: "no_companion" };
  const walletName = companion.wallet.meta.name;
  try {
    const address = await toWalletInterfaceFromDetected(
      companion.wallet
    ).getAddress();
    return { kind: "address", address };
  } catch (error) {
    return {
      kind: "refused",
      walletName,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
