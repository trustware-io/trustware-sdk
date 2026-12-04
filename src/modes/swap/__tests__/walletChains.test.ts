import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type { ChainDef } from "src/types";
import {
  chainsWalletCanSellFrom,
  connectWalletLabel,
  walletNeededToSell,
} from "src/modes/swap/walletChains";

const SOLANA = {
  chainId: "solana-mainnet-beta",
  chainType: "solana",
} as ChainDef;
const BASE = { chainId: "8453", chainType: "evm" } as ChainDef;
const POLYGON = { chainId: "137", chainType: "evm" } as ChainDef;
const BITCOIN = { chainId: "bitcoin", chainType: "bitcoin" } as ChainDef;
const ALL = [BASE, SOLANA, POLYGON, BITCOIN];

describe("chainsWalletCanSellFrom", () => {
  it("lists every chain before a wallet is connected", () => {
    assert.deepEqual(chainsWalletCanSellFrom(ALL, null), ALL);
  });

  it("keeps only EVM chains for an EVM wallet, in order", () => {
    assert.deepEqual(chainsWalletCanSellFrom(ALL, "evm"), [BASE, POLYGON]);
  });

  it("keeps only Solana for a Solana wallet", () => {
    assert.deepEqual(chainsWalletCanSellFrom(ALL, "solana"), [SOLANA]);
  });
});

describe("walletNeededToSell", () => {
  it("needs nothing before a wallet is connected", () => {
    assert.equal(walletNeededToSell(BASE, null), null);
  });

  it("needs nothing before a sell chain is picked", () => {
    assert.equal(walletNeededToSell(null, "solana"), null);
  });

  it("needs nothing when the wallet matches the sell chain", () => {
    assert.equal(walletNeededToSell(BASE, "evm"), null);
    assert.equal(walletNeededToSell(SOLANA, "solana"), null);
  });

  it("names the sell chain's family when the wallet can't send from it", () => {
    assert.equal(walletNeededToSell(BASE, "solana"), "evm");
    assert.equal(walletNeededToSell(SOLANA, "evm"), "solana");
    assert.equal(walletNeededToSell(BITCOIN, "evm"), "bitcoin");
  });

  it("throws for a sell chain with no type", () => {
    assert.throws(() => walletNeededToSell({} as ChainDef, "evm"), {
      message:
        "Sell chain undefined has no chain type to match against the evm wallet",
    });
  });
});

describe("connectWalletLabel", () => {
  it("names the wallet family", () => {
    assert.equal(connectWalletLabel("evm"), "Connect an EVM wallet");
    assert.equal(connectWalletLabel("solana"), "Connect a Solana wallet");
    assert.equal(connectWalletLabel("bitcoin"), "Connect a bitcoin wallet");
  });
});
