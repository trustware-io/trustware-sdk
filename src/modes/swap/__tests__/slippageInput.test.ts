import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { requestSlippageBps } from "src/core/routes";
import {
  SLIPPAGE_PRESETS,
  customSlippageText,
  slippageFromInput,
  startingSlippage,
} from "../slippageInput";

describe("slippageFromInput", () => {
  it("answers the slippage the route will ask for", () => {
    for (const [text, want] of [
      ["0.5", 0.5],
      ["3", 3],
      ["50", 50],
      ["0.01", 0.01],
      ["0.001", 0.01],
      ["0.0049", 0.01],
      ["0.126", 0.13],
    ] as const) {
      assert.equal(slippageFromInput(text), want, text);
    }
  });

  it("refuses what is not a slippage above 0 and up to 50", () => {
    for (const text of ["", "0", "0.0", "-1", "50.01", "abc", "1e999"]) {
      assert.equal(slippageFromInput(text), undefined, text);
    }
  });

  it("is always shown as it is sent", () => {
    for (let i = 1; i <= 50_000; i++) {
      const shown = slippageFromInput(String(i / 1000));
      assert.ok(shown !== undefined && shown >= 0.01, `${i / 1000}`);
      assert.equal(requestSlippageBps({ slippage: shown })! / 100, shown);
    }
  });
});

describe("startingSlippage", () => {
  it("is the host's setting, as the route will send it", () => {
    assert.equal(startingSlippage(2), 2);
    assert.equal(startingSlippage(1), 1);
    assert.equal(startingSlippage(0.001), 0.01);
    assert.equal(startingSlippage(0.126), 0.13);
  });

  it("is 0.5% when the host set none", () => {
    assert.equal(startingSlippage(undefined), 0.5);
  });
});

describe("customSlippageText", () => {
  it("shows a slippage no preset button shows, and only that", () => {
    for (const preset of SLIPPAGE_PRESETS) {
      assert.equal(customSlippageText(preset), "", `${preset}`);
    }
    assert.equal(customSlippageText(2), "2");
    assert.equal(customSlippageText(0.13), "0.13");
  });
});
