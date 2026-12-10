import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type { ChainDef, Token } from "src/types";
import type { YourTokenData } from "src/widget/state/deposit/types";
import { applyWalletTokenState } from "src/widget/state/deposit/useWalletTokenState";

const NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

function chain(chainId: string, name: string, symbol: string): ChainDef {
  return {
    chainId,
    networkName: name,
    networkIdentifier: name.toLowerCase(),
    chainType: "evm",
    type: "evm",
    nativeCurrency: { name: symbol, symbol, decimals: 18 },
  } as unknown as ChainDef;
}

const BASE = chain("8453", "Base", "ETH");
const POLYGON = chain("137", "Polygon", "POL");
const CHAINS = [BASE, POLYGON];

const TOKENS = [
  {
    chainId: "8453",
    address: NATIVE,
    symbol: "ETH",
    name: "Ether",
    decimals: 18,
    usdPrice: 1400,
  },
  {
    chainId: "8453",
    address: "0xusdc",
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    usdPrice: 1,
  },
  {
    chainId: "137",
    address: NATIVE,
    symbol: "POL",
    name: "POL",
    decimals: 18,
    usdPrice: 0.25,
  },
] as unknown as Parameters<typeof applyWalletTokenState>[0]["tokens"];

type Balances = Parameters<typeof applyWalletTokenState>[0]["balances"];

// 1.2 POL is worth less than 0.0003 ETH, so POL is never the largest holding
// once Base has answered.
const POLYGON_ROWS = {
  chainId: "137",
  balances: [{ category: "native", balance: "1200000000000000000" }],
};
const BASE_ROWS = {
  chainId: "8453",
  balances: [{ category: "native", balance: "300000000000000" }],
};

const BASE_ETH = TOKENS[0] as unknown as Token;
const BASE_USDC = TOKENS[1] as unknown as Token;

function apply(params: {
  balances: object[];
  complete: boolean;
  selectedToken: Token | YourTokenData | null;
  selectedChain: ChainDef | null;
}) {
  const picks: { token?: string | null; chain?: string | null } = {};
  let pickedToken: Token | YourTokenData | null | undefined;
  let rows: YourTokenData[] = [];
  applyWalletTokenState({
    balances: params.balances as unknown as Balances,
    complete: params.complete,
    chains: CHAINS,
    tokens: TOKENS,
    selectedToken: params.selectedToken,
    selectedChain: params.selectedChain,
    setSelectedToken: (token) => {
      pickedToken = token;
      picks.token = token ? `${token.symbol}@${token.chainId}` : null;
    },
    setSelectedChain: (next) => {
      picks.chain = next ? String(next.chainId) : null;
    },
    setYourWalletTokens: (next) => {
      rows = next;
    },
  });
  return {
    picks,
    pickedToken,
    rows: rows.map((row) => `${row.symbol}@${row.chainId}`),
  };
}

describe("applyWalletTokenState on a streamed load", () => {
  it("keeps the selected token while its chain hasn't answered yet", () => {
    const { picks, rows } = apply({
      balances: [POLYGON_ROWS],
      complete: false,
      selectedToken: BASE_ETH,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, {});
    assert.deepEqual(rows, ["POL@137"]);
  });

  it("refreshes the selected token from its row once its chain answers", () => {
    const { picks, pickedToken, rows } = apply({
      balances: [POLYGON_ROWS, BASE_ROWS],
      complete: false,
      selectedToken: BASE_ETH,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, { token: "ETH@8453" });
    assert.deepEqual(rows, ["ETH@8453", "POL@137"]);
    // The catalog token it replaces carries no balance; the wallet row does.
    assert.equal("balance" in BASE_ETH, false);
    assert.notEqual(pickedToken, BASE_ETH);
    assert.equal(
      (pickedToken as YourTokenData | undefined)?.balance,
      "300000000000000"
    );
  });

  it("keeps the selected token through an attempt that found nothing", () => {
    const { picks, rows } = apply({
      balances: [],
      complete: false,
      selectedToken: BASE_ETH,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, {});
    assert.deepEqual(rows, []);
  });

  it("picks the largest holding so far when nothing is selected", () => {
    const { picks } = apply({
      balances: [POLYGON_ROWS],
      complete: false,
      selectedToken: null,
      selectedChain: null,
    });

    assert.deepEqual(picks, { token: "POL@137", chain: "137" });
  });
});

describe("applyWalletTokenState on a complete load", () => {
  it("keeps a held token and its chain", () => {
    const { picks } = apply({
      balances: [POLYGON_ROWS, BASE_ROWS],
      complete: true,
      selectedToken: BASE_ETH,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, { token: "ETH@8453" });
  });

  it("replaces a token the wallet doesn't hold with its largest holding", () => {
    const { picks } = apply({
      balances: [POLYGON_ROWS, BASE_ROWS],
      complete: true,
      selectedToken: BASE_USDC,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, { token: "ETH@8453" });
  });

  it("moves the chain with the token it picks", () => {
    const { picks } = apply({
      balances: [POLYGON_ROWS],
      complete: true,
      selectedToken: BASE_USDC,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, { token: "POL@137", chain: "137" });
  });

  it("clears the token when the wallet holds nothing", () => {
    const { picks, rows } = apply({
      balances: [],
      complete: true,
      selectedToken: BASE_ETH,
      selectedChain: BASE,
    });

    assert.deepEqual(picks, { token: null });
    assert.deepEqual(rows, []);
  });
});
