import { strict as assert } from "node:assert";
import { afterEach, describe, it } from "node:test";
import type { DetectedWallet, WalletId } from "src/types";
import {
  companionAddress,
  companionRole,
  connectedCompanion,
  findCompanionWallet,
  switchToCompanion,
  type CompanionFamily,
  type CompanionRole,
} from "src/wallets/companion";
import { walletManager } from "src/wallets/manager";
import { WALLETS } from "src/wallets/metadata";
import { detectSolanaWallets } from "src/wallets/solana";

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

/**
 * An injected EIP-1193 provider. `refuse` makes eth_requestAccounts fail, and
 * `approval` holds it open until that promise settles, like a wallet prompt
 * the user has not answered yet.
 */
function evmProvider(
  options: { refuse?: string; approval?: Promise<void> } = {}
) {
  const listeners = new Map<string, Listener[]>();
  const provider = {
    requests: [] as string[],
    async request({ method }: { method: string }) {
      provider.requests.push(method);
      if (method === "eth_requestAccounts") {
        await options.approval;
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

/**
 * A Wallet Standard wallet named MetaMask, which is how MetaMask exposes its
 * Solana account. `refuse` makes standard:connect fail.
 */
function metaMaskStandardWallet(options: { refuse?: string } = {}) {
  const account = {
    address: SOL_ADDRESS,
    publicKey: new Uint8Array(32),
    chains: ["solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"],
    features: ["solana:signTransaction"],
  };
  const wallet = {
    name: "MetaMask",
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>",
    chains: ["solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"],
    accounts: [] as (typeof account)[],
    connectCalls: [] as ({ silent?: boolean } | undefined)[],
    features: {
      "standard:connect": {
        async connect(connectOptions?: { silent?: boolean }) {
          wallet.connectCalls.push(connectOptions);
          if (options.refuse) throw new Error(options.refuse);
          return { accounts: [account] };
        },
      },
    },
  };
  return wallet;
}

/**
 * MetaMask (Solana) as the SDK detects it: through the Wallet Standard
 * registry, wrapped by the SDK's own adapter. The window exists only for the
 * detection call.
 */
function detectMetaMaskSolana(
  standardWallet: ReturnType<typeof metaMaskStandardWallet>
): DetectedWallet {
  const globals = globalThis as { window?: unknown };
  assert.equal(
    globals.window,
    undefined,
    "test setup: a window already exists"
  );
  globals.window = {
    dispatchEvent(event: Event & { detail?: { register(w: unknown): void } }) {
      if (event.type === "wallet-standard:app-ready") {
        event.detail?.register(standardWallet);
      }
      return true;
    },
  };
  try {
    const detected = detectSolanaWallets(WALLETS);
    assert.deepEqual(
      detected.map((wallet) => wallet.meta.id),
      ["metamask-solana"]
    );
    return detected[0];
  } finally {
    delete globals.window;
  }
}

describe("findCompanionWallet", () => {
  const phantomSolana = detectedSolana("phantom-solana", solanaProvider());
  const phantomEvm = detectedEvm("phantom-evm", evmProvider());
  const metamask = detectedEvm("metamask", evmProvider());
  const metamaskSolana = detectedSolana("metamask-solana", solanaProvider());
  const solflare = detectedSolana("solflare", solanaProvider());
  const rabby = detectedEvm("rabby", evmProvider());
  const all = [
    metamask,
    phantomEvm,
    phantomSolana,
    metamaskSolana,
    solflare,
    rabby,
  ];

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

  it("pairs MetaMask (Solana) with MetaMask", () => {
    assert.deepEqual(findCompanionWallet("metamask-solana", all), {
      wallet: metamask,
      family: "evm",
    });
  });

  it("pairs MetaMask with MetaMask (Solana)", () => {
    assert.deepEqual(findCompanionWallet("metamask", all), {
      wallet: metamaskSolana,
      family: "solana",
    });
  });

  it("finds no companion for a wallet with no pair", () => {
    for (const id of ["rabby", "solflare", "walletconnect", "nope"]) {
      assert.equal(findCompanionWallet(id, all), null, id);
    }
    assert.equal(findCompanionWallet(null, all), null);
  });

  it("never pairs one app's account with another app's", () => {
    assert.equal(
      findCompanionWallet("metamask", [metamask, phantomSolana, solflare]),
      null
    );
    assert.equal(
      findCompanionWallet("metamask-solana", [metamaskSolana, phantomEvm]),
      null
    );
    assert.equal(
      findCompanionWallet("phantom-evm", [phantomEvm, metamaskSolana]),
      null
    );
  });

  it("makes every pair mutual and across chain families", () => {
    const everyWallet: DetectedWallet[] = WALLETS.map((meta) => ({
      meta,
      via: meta.ecosystem === "solana" ? "solana-window" : "eip6963",
      provider: {},
    }));
    const paired: string[] = [];
    for (const wallet of everyWallet) {
      const companion = findCompanionWallet(wallet.meta.id, everyWallet);
      if (!companion) continue;
      paired.push(wallet.meta.id);
      assert.notEqual(companion.family, wallet.meta.ecosystem, wallet.meta.id);
      assert.equal(
        findCompanionWallet(companion.wallet.meta.id, everyWallet)?.wallet,
        wallet,
        wallet.meta.id
      );
    }
    assert.deepEqual(paired.sort(), [
      "metamask",
      "metamask-solana",
      "phantom-evm",
      "phantom-solana",
    ]);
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

    const result = await switchToCompanion();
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
    await switchToCompanion();

    assert.equal(connectedCompanion()?.wallet.meta.id, "phantom-solana");
    assert.equal(connectedCompanion()?.family, "solana");
    assert.deepEqual(await companionAddress(), {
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

    const result = await switchToCompanion();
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

  it("ends with no wallet connected, and says so, when the companion cannot be adopted", async () => {
    const evm = evmProvider();
    evm.on = () => {
      throw new Error("provider.on is not supported");
    };
    const solana = await connectPhantomSolana(evm);
    const statuses: string[] = [];
    const unsubscribe = walletManager.onChange((status) =>
      statuses.push(status)
    );

    await assert.rejects(switchToCompanion(), {
      message: "provider.on is not supported",
    });
    unsubscribe();

    assert.equal(walletManager.status, "error");
    assert.equal(walletManager.error, "provider.on is not supported");
    assert.equal(walletManager.isConnected, false);
    assert.equal(walletManager.wallet, null);
    assert.equal(walletManager.connectedVia, null);
    assert.equal(walletManager.connectedWalletId, null);
    assert.deepEqual(statuses, ["error"]);
    assert.equal(solana.listenerCount("disconnect"), 0);
    assert.equal(connectedCompanion(), null);
  });

  it("connects nothing when the user disconnected while the companion's prompt was open", async () => {
    let approve = () => {};
    const approval = new Promise<void>((resolve) => {
      approve = resolve;
    });
    const evm = evmProvider({ approval });
    await connectPhantomSolana(evm);

    const pending = switchToCompanion();
    await walletManager.disconnect();
    assert.equal(walletManager.status, "idle");
    approve();

    assert.deepEqual(await pending, {
      kind: "superseded",
      walletName: "Phantom (EVM)",
    });
    assert.equal(walletManager.status, "idle");
    assert.equal(walletManager.wallet, null);
    assert.equal(walletManager.connectedWalletId, null);
    assert.equal(walletManager.address, null);
    assert.equal(evm.listenerCount("accountsChanged"), 0);
  });

  it("leaves a wallet the user connected while the companion's prompt was open", async () => {
    let approve = () => {};
    const approval = new Promise<void>((resolve) => {
      approve = resolve;
    });
    const evm = evmProvider({ approval });
    const phantomSolana = detectedSolana("phantom-solana", solanaProvider());
    const rabby = detectedEvm("rabby", evmProvider());
    walletManager.setDetected([
      phantomSolana,
      detectedEvm("phantom-evm", evm),
      rabby,
    ]);
    await walletManager.connectDetected(phantomSolana);

    const pending = switchToCompanion();
    await walletManager.connectDetected(rabby);
    assert.equal(walletManager.connectedWalletId, "rabby");
    approve();

    assert.deepEqual(await pending, {
      kind: "superseded",
      walletName: "Phantom (EVM)",
    });
    assert.equal(walletManager.status, "connected");
    assert.equal(walletManager.connectedWalletId, "rabby");
    assert.equal(walletManager.wallet?.ecosystem, "evm");
    assert.equal(evm.listenerCount("accountsChanged"), 0);
  });

  it("does not adopt the companion when the same wallet was reconnected meanwhile", async () => {
    let approve = () => {};
    const approval = new Promise<void>((resolve) => {
      approve = resolve;
    });
    const evm = evmProvider({ approval });
    const solana = solanaProvider();
    const phantomSolana = detectedSolana("phantom-solana", solana);
    walletManager.setDetected([phantomSolana, detectedEvm("phantom-evm", evm)]);
    await walletManager.connectDetected(phantomSolana);

    const pending = switchToCompanion();
    await walletManager.disconnect();
    await walletManager.connectDetected(phantomSolana);
    approve();

    assert.deepEqual(await pending, {
      kind: "superseded",
      walletName: "Phantom (EVM)",
    });
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
    assert.equal(walletManager.wallet?.ecosystem, "solana");
  });

  it("reads the companion's address without replacing the connected wallet", async () => {
    const evm = evmProvider();
    await connectPhantomSolana(evm);

    assert.deepEqual(await companionAddress(), {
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

    assert.deepEqual(await companionAddress(), {
      kind: "refused",
      walletName: "Phantom (EVM)",
      message: "User rejected the request.",
    });
    assert.equal(walletManager.connectedWalletId, "phantom-solana");
  });

  it("connects MetaMask (Solana) in place of MetaMask", async () => {
    const evm = evmProvider();
    const standardWallet = metaMaskStandardWallet();
    const metamask = detectedEvm("metamask", evm);
    walletManager.setDetected([
      metamask,
      detectMetaMaskSolana(standardWallet),
      detectedSolana("phantom-solana", solanaProvider()),
    ]);
    await walletManager.connectDetected(metamask);
    assert.equal(walletManager.connectedWalletId, "metamask");
    assert.equal(connectedCompanion()?.wallet.meta.id, "metamask-solana");

    const result = await switchToCompanion();

    assert.equal(result.kind, "switched");
    assert.equal(walletManager.status, "connected");
    assert.equal(walletManager.connectedWalletId, "metamask-solana");
    assert.equal(walletManager.connectedVia, "extension");
    assert.equal(walletManager.wallet?.ecosystem, "solana");
    assert.equal(walletManager.address, SOL_ADDRESS);
    assert.deepEqual(standardWallet.connectCalls, [{ silent: false }]);
    assert.equal(evm.listenerCount("accountsChanged"), 0);
    assert.equal(connectedCompanion()?.wallet, metamask);
  });

  it("connects MetaMask in place of MetaMask (Solana)", async () => {
    const evm = evmProvider();
    const metamaskSolana = detectMetaMaskSolana(metaMaskStandardWallet());
    walletManager.setDetected([
      detectedEvm("metamask", evm),
      metamaskSolana,
      detectedEvm("phantom-evm", evmProvider()),
    ]);
    await walletManager.connectDetected(metamaskSolana);
    assert.equal(walletManager.connectedWalletId, "metamask-solana");

    const result = await switchToCompanion();

    assert.equal(result.kind, "switched");
    assert.equal(walletManager.connectedWalletId, "metamask");
    assert.equal(walletManager.wallet?.ecosystem, "evm");
    assert.equal(walletManager.address, EVM_ADDRESS);
    assert.equal(evm.listenerCount("accountsChanged"), 1);
  });

  it("reads MetaMask's Solana address while MetaMask stays connected", async () => {
    const standardWallet = metaMaskStandardWallet();
    const metamask = detectedEvm("metamask", evmProvider());
    walletManager.setDetected([metamask, detectMetaMaskSolana(standardWallet)]);
    await walletManager.connectDetected(metamask);

    assert.deepEqual(await companionAddress(), {
      kind: "address",
      address: SOL_ADDRESS,
    });
    assert.equal(walletManager.connectedWalletId, "metamask");
    assert.equal(walletManager.wallet?.ecosystem, "evm");
    // A second read reuses the account the first one was given.
    assert.deepEqual(await companionAddress(), {
      kind: "address",
      address: SOL_ADDRESS,
    });
    assert.deepEqual(standardWallet.connectCalls, [{ silent: false }]);
  });

  it("keeps MetaMask connected when its Solana account is refused", async () => {
    const evm = evmProvider();
    const metamask = detectedEvm("metamask", evm);
    walletManager.setDetected([
      metamask,
      detectMetaMaskSolana(
        metaMaskStandardWallet({ refuse: "User rejected the request." })
      ),
    ]);
    await walletManager.connectDetected(metamask);

    assert.deepEqual(await switchToCompanion(), {
      kind: "refused",
      walletName: "MetaMask (Solana)",
      message: "User rejected the request.",
    });
    assert.deepEqual(await companionAddress(), {
      kind: "refused",
      walletName: "MetaMask (Solana)",
      message: "User rejected the request.",
    });
    assert.equal(walletManager.status, "connected");
    assert.equal(walletManager.connectedWalletId, "metamask");
    assert.equal(walletManager.address, EVM_ADDRESS);
    assert.equal(evm.listenerCount("accountsChanged"), 1);
  });

  it("has no companion for a wallet with no pair", async () => {
    const solflare = detectedSolana("solflare", solanaProvider());
    walletManager.setDetected([
      solflare,
      detectedEvm("phantom-evm", evmProvider()),
    ]);
    await walletManager.connectDetected(solflare);

    assert.equal(connectedCompanion(), null);
    assert.deepEqual(await switchToCompanion(), {
      kind: "no_companion",
    });
    assert.deepEqual(await companionAddress(), {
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

    assert.equal(connectedCompanion(), null);
    assert.deepEqual(await switchToCompanion(), {
      kind: "no_companion",
    });
  });

  it("adds no companion member to the public walletManager", () => {
    const members = new Set<string>();
    for (
      let holder: object | null = walletManager;
      holder && holder !== Object.prototype;
      holder = Object.getPrototypeOf(holder)
    ) {
      for (const name of Object.getOwnPropertyNames(holder)) members.add(name);
    }
    assert.deepEqual(
      [...members].filter((name) => /companion/i.test(name)),
      []
    );
  });

  it("has no companion while nothing is connected", async () => {
    walletManager.setDetected([
      detectedSolana("phantom-solana", solanaProvider()),
      detectedEvm("phantom-evm", evmProvider()),
    ]);

    assert.equal(connectedCompanion(), null);
    assert.deepEqual(await companionAddress(), {
      kind: "no_companion",
    });
  });
});
