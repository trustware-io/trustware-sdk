import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { resolveConfig } from "src/config/merge";
import { TrustwareProvider } from "src/provider";
import type { TrustwareConfigOptions } from "src/types";
import { DepositProvider } from "src/widget/context/DepositContext";
import { useRoutePreviewModel } from "../useRoutePreviewModel";

/** The slippage in the deposit widget's route options, which decide when it
 *  fetches a new quote. */
function previewSlippage(defaultSlippage?: number): number {
  const options: TrustwareConfigOptions = {
    apiKey: "test-key",
    routes: {
      toChain: "8453",
      toToken: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
      toAddress: "0x1111111111111111111111111111111111111111",
      ...(defaultSlippage === undefined ? {} : { defaultSlippage }),
    },
  };
  const config = resolveConfig(options);
  const seen: number[] = [];
  function Probe() {
    const { routeConfig } = useRoutePreviewModel({
      amountValidationError: null,
      amountWei: 1_000_000n,
      config,
      isReady: false,
      routeRefreshMs: 60_000,
      selectedChain: null,
      selectedToken: null,
      walletAddress: null,
    });
    seen.push(routeConfig.slippage);
    return null;
  }
  renderToStaticMarkup(
    createElement(TrustwareProvider, {
      config: options,
      children: createElement(DepositProvider, {
        children: createElement(Probe),
      }),
    })
  );
  const [slippage] = seen;
  if (slippage === undefined) throw new Error("the probe never rendered");
  return slippage;
}

describe("useRoutePreviewModel slippage", () => {
  it("follows the integrator's defaultSlippage", () => {
    assert.equal(previewSlippage(0.3), 0.3);
    assert.equal(previewSlippage(2), 2);
  });

  it("is 1% when none is set", () => {
    assert.equal(previewSlippage(), 1);
  });
});
