import { strict as assert } from "node:assert";
import { afterEach, describe, it } from "node:test";
import type { DetectedWallet, WalletId } from "src/types";
import {
  companionRole,
  findCompanionWallet,
  type CompanionFamily,
  type CompanionRole,
} from "src/wallets/companion";
import { walletManager } from "src/wallets/manager";
import { WALLETS } from "src/wallets/metadata";

const EVM_ADDRESS = "0x8867C472cee6598B6be3f1d4D1F8e77e79E8659b";
const SOL_ADDRESS = "CA2Xkw6pfxMUdJnfN9AsP6ZaaGxbjHvPKTCY3Ptb6nJ4";

function metaOf(id: WalletId) {
  const meta = WALLETS.find((wallet) => wallet.id === id);
  if (!meta) throw new Error(`test setup: no wallet meta "${id}"`);
  return meta;
}

type Listener = (...args: unknown[]) => void;

/** An injected Solana provider. `refuse` makes connect() fail. */
function solanaProvider(options: { refuse?: string } = {}) {
  const listeners = new Map<string, Listener[]>();
  const provider = {
    publicKey: undefined as { toString(): string } | undefined,
    connectCalls: 0,
    async connect() {
      provider.connectCalls += 1;
      if (options.refuse) throw new Error(options.refuse);
      provider.publicKey = { toString: () => SOL_ADDRESS };
      return { publicKey: provider.publicKey };
    },
    async disconnect() {
      provider.publicKey = undefined;
    },
    on(event: string, listener: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    off(event: string, listener: Listener) {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((held) => held !== listener)
      );
    },
    emit(event: string) {
      for (const listener of listeners.get(event) ?? []) listener();
    },
    listenerCount: (event: string) => (listeners.get(event) ?? []).length,
  };
  return provider;
}

/** An injected EIP-1193 provider. `refuse` makes eth_requestAccounts fail. */
function evmProvider(options: { refuse?: string } = {}) {
  const listeners = new Map<string, Listener[]>();
  const provider = {
    requests: [] as string[],
    async request({ method }: { method: string }) {
      provider.requests.push(method);
      if (method === "eth_requestAccounts") {
        if (options.refuse) {
          throw Object.assign(new Error(options.refuse), { code: 4001 });
        }
        return [EVM_ADDRESS];
      }
      if (method === "eth_chainId") return "0x2105";
      throw new Error(`test provider: unexpected method "${method}"`);
    },
    on(event: string, listener: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    removeListener(event: string, listener: Listener) {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((held) => held !== listener)
      );
    },
    listenerCount: (event: string) => (listeners.get(event) ?? []).length,
  };
  return provider;
}

function detectedSolana(
  id: WalletId,
  provider: ReturnType<typeof solanaProvider>
): DetectedWallet {
  return { meta: metaOf(id), via: "solana-window", provider };
}

function detectedEvm(
  id: WalletId,
  provider: ReturnType<typeof evmProvider>
): DetectedWallet {
  return { meta: metaOf(id), via: "eip6963", provider };
}

describe("findCompanionWallet", () => {
  const phantomSolana = detectedSolana("phantom-solana", solanaProvider());
  const phantomEvm = detectedEvm("phantom-evm", evmProvider());
  const metamask = detectedEvm("metamask", evmProvider());
  const solflare = detectedSolana("solflare", solanaProvider());
  const all = [metamask, phantomEvm, phantomSolana, solflare];

  it("pairs Phantom (Solana) with Phantom (EVM)", () => {
    assert.deepEqual(findCompanionWallet("phantom-solana", all), {
      wallet: phantomEvm,
      family: "evm",
    });
  });

  it("pairs Phantom (EVM) with Phantom (Solana)", () => {
    assert.deepEqual(findCompanionWallet("phantom-evm", all), {
      wallet: phantomSolana,
      family: "solana",
    });
  });

  it("finds no companion for a wallet with no pair", () => {
    for (const id of ["metamask", "solflare", "walletconnect", "nope"]) {
      assert.equal(findCompanionWallet(id, all), null, id);
    }
    assert.equal(findCompanionWallet(null, all), null);
  });

  it("finds no companion when the pair was not detected", () => {
    assert.equal(
      findCompanionWallet("phantom-solana", [phantomSolana, metamask]),
      null
    );
  });

  it("finds no companion when the pair has no provider", () => {
    const withoutProvider: DetectedWallet = {
      meta: metaOf("phantom-evm"),
      via: "eip6963",
    };
    assert.equal(
      findCompanionWallet("phantom-solana", [phantomSolana, withoutProvider]),
      null
    );
  });
});

describe("companionRole", () => {
  const CASES: [
    string,
    CompanionFamily,
    string | undefined,
    string | undefined,
    CompanionRole,
  ][] = [
    [
      "Solana wallet selling Base ETH for SOL",
      "solana",
      "evm",
      "solana",
      "sends",
    ],
    [
      "Solana wallet selling Base ETH for Base USDC",
      "solana",
      "evm",
      "evm",
      "sends",
    ],
    [
      "Solana wallet selling SOL for Base USDC",
      "solana",
      "solana",
      "evm",
      "receives",
    ],
    [
      "Solana wallet selling SOL for USDC on Solana",
      "solana",
      "solana",
      "solana",
      "unused",
    ],
    ["EVM wallet selling SOL for Base ETH", "evm", "solana", "evm", "sends"],
    ["EVM wallet selling Base ETH for SOL", "evm", "evm", "solana", "receives"],
    [
      "EVM wallet selling Base ETH for Polygon POL",
      "evm",
      "evm",
      "evm",
      "unused",
    ],
    [
      "a sell chain neither account is on",
      "solana",
      "cosmos",
      "solana",
      "unused",
    ],
    [
      "a buy chain neither account is on",
      "solana",
      "solana",
      "cosmos",
      "unused",
    ],
    ["no sell chain picked yet", "solana", undefined, "evm", "unused"],
    ["no buy chain picked yet", "solana", "solana", undefined, "unused"],
  ];

  for (const [label, walletFamily, fromFamily, toFamily, expected] of CASES) {
    it(`${label}: ${expected}`, () => {
      const companionFamily = walletFamily === "evm" ? "solana" : "evm";
      assert.equal(
        companionRole({ walletFamily, companionFamily, fromFamily, toFamily }),
        expected
      );
    });
  }

  it("is unused whenever the wallet or its companion is missing", () => {
    const families = ["evm", "solana", "cosmos", undefined];
    for (const fromFamily of families) {
      for (const toFamily of families) {
        for (const walletFamily of ["evm", "solana", null] as const) {
          assert.equal(
            companionRole({
              walletFamily,
              companionFamily: null,
              fromFamily,
              toFamily,
            }),
            "unused"
          );
        }
        for (const companionFamily of ["evm", "solana"] as const) {
          assert.equal(
            companionRole({
              walletFamily: null,
              companionFamily,
              fromFamily,
              toFamily,
            }),
            "unused"
          );
        }
      }
    }
  });

  it("never has the companion send a chain the connected wallet can send", () => {
    const families = ["evm", "solana", "cosmos", undefined];
    for (const walletFamily of ["evm", "solana"] as const) {
      const companionFamily = walletFamily === "evm" ? "solana" : "evm";
      for (const toFamily of families) {
        assert.notEqual(
          companionRole({
            walletFamily,
            companionFamily,
            fromFamily: walletFamily,
            toFamily,
          }),
          "sends"
        );
      }
    }
  });

  it("crashes on a companion of the connected wallet's own family", () => {
    assert.throws(
      () =>
        companionRole({
          walletFamily: "evm",
          companionFamily: "evm",
          fromFamily: "evm",
          toFamily: "solana",
        }),
      {
        message:
          'A companion wallet must be on the other chain family, but both are "evm"',
      }
    );
  });
});

describe("walletManager and a companion wallet", () => {
  afterEach(async () => {
    await walletManager.disconnect();
    walletManager.setDetected([]);
  });

  async function connectPhantomSolana(
    evm: ReturnType<typeof evmProvider>,
    solana = solanaProvider()
  ) {
    const phantomSolana = detectedSolana("phantom-solana", solana);
    walletManager.setDetected([
      phantomSolana,
      detectedEvm("phantom-evm", evm),
      detectedEvm("metamask", evmProvider()),
    ]);
    await walletManager.connectDetected(phantomSolana);
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
    return solana;
  }

  it("connects Phantom (EVM) in place of Phantom (Solana)", async () => {
    const evm = evmProvider();
    const solana = await connectPhantomSolana(evm);
    const statuses: string[] = [];
    const unsubscribe = walletManager.onChange((status) =>
      statuses.push(status)
    );

    const result = await walletManager.switchToCompanion();
    unsubscribe();

    assert.equal(result.kind, "switched");
    assert.equal(walletManager.status, "connected");
    assert.equal(walletManager.connectedWalletId, "phantom-evm");
    assert.equal(walletManager.connectedVia, "extension");
    assert.equal(walletManager.wallet?.ecosystem, "evm");
    assert.equal(await walletManager.wallet?.getAddress(), EVM_ADDRESS);
    assert.equal(walletManager.address, EVM_ADDRESS);
    assert.deepEqual(statuses, ["connected"]);
    // The first wallet's listeners are gone; the new wallet's are bound.
    assert.equal(solana.listenerCount("disconnect"), 0);
    assert.equal(evm.listenerCount("accountsChanged"), 1);
  });

  it("offers the first account as the companion after the switch", async () => {
    await connectPhantomSolana(evmProvider());
    await walletManager.switchToCompanion();

    assert.equal(walletManager.companion?.wallet.meta.id, "phantom-solana");
    assert.equal(walletManager.companion?.family, "solana");
    assert.deepEqual(await walletManager.companionAddress(), {
      kind: "address",
      address: SOL_ADDRESS,
    });
    assert.equal(walletManager.connectedWalletId, "phantom-evm");
  });

  it("keeps the first wallet connected when the companion refuses", async () => {
    const solana = await connectPhantomSolana(
      evmProvider({ refuse: "User rejected the request." })
    );
    const statuses: string[] = [];
    const unsubscribe = walletManager.onChange((status) =>
      statuses.push(status)
    );

    const result = await walletManager.switchToCompanion();
    unsubscribe();

    assert.deepEqual(result, {
      kind: "refused",
      walletName: "Phantom (EVM)",
      message: "User rejected the request.",
    });
    assert.equal(walletManager.status, "connected");
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
    assert.equal(walletManager.wallet?.ecosystem, "solana");
    assert.equal(await walletManager.wallet?.getAddress(), SOL_ADDRESS);
    assert.deepEqual(statuses, []);
    // Its listeners are still bound: a disconnect in the wallet still lands.
    assert.equal(solana.listenerCount("disconnect"), 1);
    solana.emit("disconnect");
    assert.equal(walletManager.status, "idle");
  });

  it("reads the companion's address without replacing the connected wallet", async () => {
    const evm = evmProvider();
    await connectPhantomSolana(evm);

    assert.deepEqual(await walletManager.companionAddress(), {
      kind: "address",
      address: EVM_ADDRESS,
    });
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
    assert.equal(walletManager.wallet?.ecosystem, "solana");
    assert.deepEqual(evm.requests, ["eth_requestAccounts"]);
  });

  it("reports a companion that will not share its address", async () => {
    await connectPhantomSolana(
      evmProvider({ refuse: "User rejected the request." })
    );

    assert.deepEqual(await walletManager.companionAddress(), {
      kind: "refused",
      walletName: "Phantom (EVM)",
      message: "User rejected the request.",
    });
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
  });

  it("has no companion for a wallet with no pair", async () => {
    const solflare = detectedSolana("solflare", solanaProvider());
    walletManager.setDetected([
      solflare,
      detectedEvm("phantom-evm", evmProvider()),
    ]);
    await walletManager.connectDetected(solflare);

    assert.equal(walletManager.companion, null);
    assert.deepEqual(await walletManager.switchToCompanion(), {
      kind: "no_companion",
    });
    assert.deepEqual(await walletManager.companionAddress(), {
      kind: "no_companion",
    });
    assert.equal(walletManager.connectedWalletId, "solflare");
  });

  it("has no companion for a wallet the host attached", async () => {
    walletManager.setDetected([
      detectedSolana("phantom-solana", solanaProvider()),
      detectedEvm("phantom-evm", evmProvider()),
    ]);
    walletManager.attachWallet({
      ecosystem: "evm",
      type: "eip1193",
      getAddress: async () => EVM_ADDRESS,
      getChainId: async () => 8453,
      switchChain: async () => {},
      request: async () => null,
    });

    assert.equal(walletManager.companion, null);
    assert.deepEqual(await walletManager.switchToCompanion(), {
      kind: "no_companion",
    });
  });

  it("has no companion while nothing is connected", async () => {
    walletManager.setDetected([
      detectedSolana("phantom-solana", solanaProvider()),
      detectedEvm("phantom-evm", evmProvider()),
    ]);

    assert.equal(walletManager.companion, null);
    assert.deepEqual(await walletManager.companionAddress(), {
      kind: "no_companion",
    });
  });
});
