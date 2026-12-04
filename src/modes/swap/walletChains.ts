import type { ChainDef, ChainType, WalletInterFaceAPI } from "src/types";
import { normalizeChainType } from "src/utils/chains";

/** The chain family a connected wallet signs for. */
export type WalletEcosystem = WalletInterFaceAPI["ecosystem"];

// The sell side is sent from the connected wallet's own address, so it must
// be on a chain of that wallet's family: a Solana address can't send from
// Base, and the route request would fail address validation.

/** The chains the connected wallet can sell from; all of them before one
 *  is connected. */
export function chainsWalletCanSellFrom(
  chains: ChainDef[],
  ecosystem: WalletEcosystem | null
): ChainDef[] {
  if (!ecosystem) return chains;
  return chains.filter((chain) => normalizeChainType(chain) === ecosystem);
}

/**
 * The chain family the sell side needs a wallet for, when the connected
 * wallet can't send from it. Null when no wallet is connected yet, no sell
 * chain is picked, or the wallet matches.
 */
export function walletNeededToSell(
  fromChain: ChainDef | null,
  ecosystem: WalletEcosystem | null
): ChainType | null {
  if (!ecosystem || !fromChain) return null;
  const fromType = normalizeChainType(fromChain);
  if (!fromType) {
    throw new Error(
      `Sell chain ${String(fromChain.chainId)} has no chain type to match against the ${ecosystem} wallet`
    );
  }
  return fromType === ecosystem ? null : fromType;
}

/** "Connect an EVM wallet", "Connect a Solana wallet". */
export function connectWalletLabel(chainType: ChainType): string {
  switch (chainType) {
    case "evm":
      return "Connect an EVM wallet";
    case "solana":
      return "Connect a Solana wallet";
    default:
      return `Connect a ${chainType} wallet`;
  }
}
