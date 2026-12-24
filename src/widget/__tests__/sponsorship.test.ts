import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { sponsorshipAttempt } from "../helpers/sponsorship";

const walletAddress = "0x1111111111111111111111111111111111111111";
const wallet = {
  ecosystem: "evm",
  type: "eip1193",
  getAddress: async () => walletAddress,
  getChainId: async () => 8453,
  switchChain: async () => {},
  request: async () => {},
} as const;
const route = {
  sponsorship: {
    paymaster: "0x00000000000000000000000000000000000000bb",
    entryPoint: "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
    chainId: "8453",
  },
  txReq: { chainId: "8453", data: "0xabcdef" },
};
const review = {
  route,
  wallet,
  walletAddress,
  fromTokenAddress: "0x2222222222222222222222222222222222222222",
  fallbackChainId: undefined,
  disabled: false,
};

describe("widget sponsorship eligibility", () => {
  it("can request sponsorship for an ERC20 with an EIP-1193 wallet", () => {
    assert.deepEqual(sponsorshipAttempt(review), { wallet, chainId: 8453 });
    assert.equal(
      sponsorshipAttempt({ ...review, route: { txReq: route.txReq } }),
      null
    );
  });

  it("keeps the direct approval flow for wagmi and after a failed attempt", () => {
    const wagmi = {
      ...wallet,
      type: "wagmi",
      sendTransaction: async () => ({ hash: "0x1234" as const }),
    } as const;
    assert.equal(sponsorshipAttempt({ ...review, wallet: wagmi }), null);
    assert.equal(sponsorshipAttempt({ ...review, disabled: true }), null);
  });

  it("keeps native token sends on the direct path even with a hint", () => {
    assert.equal(
      sponsorshipAttempt({
        ...review,
        fromTokenAddress: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
      }),
      null
    );
  });
});
