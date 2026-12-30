import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { Trustware } from "src/core";
import { TrustwareConfigStore } from "../store";

const init = (defaultSlippage?: number) =>
  TrustwareConfigStore.init({
    apiKey: "test-key",
    mode: "swap",
    routes: defaultSlippage === undefined ? {} : { defaultSlippage },
  });

const slippages = () => {
  const { defaultSlippage, configuredSlippage } =
    TrustwareConfigStore.get().routes;
  return { defaultSlippage, configuredSlippage };
};

describe("configured slippage", () => {
  beforeEach(() => init());

  it("tells a host that set 1% from one that set nothing", () => {
    assert.deepEqual(slippages(), {
      defaultSlippage: 1,
      configuredSlippage: undefined,
    });
    init(1);
    assert.deepEqual(slippages(), {
      defaultSlippage: 1,
      configuredSlippage: 1,
    });
  });

  it("is capped at 5, and is not set by an unusable value", () => {
    init(8);
    assert.deepEqual(slippages(), {
      defaultSlippage: 5,
      configuredSlippage: 5,
    });
    for (const unusable of [0, -1, Number.NaN]) {
      init(unusable);
      assert.deepEqual(
        slippages(),
        { defaultSlippage: 1, configuredSlippage: undefined },
        `${unusable}`
      );
    }
  });

  it("survives an update that doesn't touch it, set or not", () => {
    TrustwareConfigStore.update({ theme: "dark" });
    assert.equal(slippages().configuredSlippage, undefined);
    TrustwareConfigStore.update({ routes: { defaultSlippage: 0.3 } });
    TrustwareConfigStore.update({ routes: { toChain: "8453" } });
    assert.deepEqual(slippages(), {
      defaultSlippage: 0.3,
      configuredSlippage: 0.3,
    });
  });

  it("survives the destination setters, which keep each other's values", () => {
    for (const configured of [undefined, 0.3]) {
      init(configured);
      const address = "0x1111111111111111111111111111111111111111";
      Trustware.setDestinationChain("8453");
      Trustware.setDestinationToken("0xtoken");
      Trustware.setDestinationAddress(address);
      const { routes } = TrustwareConfigStore.get();
      assert.equal(routes.configuredSlippage, configured);
      assert.equal(routes.defaultSlippage, configured ?? 1);
      assert.equal(routes.toChain, "8453");
      assert.equal(routes.toToken, "0xtoken");
      assert.equal(routes.toAddress, address);
      Trustware.setDestinationAddress(null);
      assert.equal(TrustwareConfigStore.get().routes.toAddress, undefined);
    }
  });
});
