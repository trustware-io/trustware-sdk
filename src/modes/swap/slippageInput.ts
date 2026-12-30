import { requestSlippageBps } from "src/core/routes";

/** The highest custom slippage the settings box takes, in percent. */
export const MAX_CUSTOM_SLIPPAGE = 50;

/** The one-tap choices in the swap settings, in percent. */
export const SLIPPAGE_PRESETS: readonly number[] = [0.1, 0.5, 1];

const DEFAULT_SWAP_SLIPPAGE = 0.5;

/**
 * The slippage, in percent, that a route asks for when this is typed in the
 * custom box. Routes take whole basis points, so it is the typed figure as
 * the request will carry it. Undefined when the text is not a slippage above
 * 0 and up to the maximum.
 */
export function slippageFromInput(text: string): number | undefined {
  const slippage = Number.parseFloat(text);
  if (!(slippage > 0 && slippage <= MAX_CUSTOM_SLIPPAGE)) return undefined;
  return slippageAsSent(slippage);
}

/** Where the swap widget starts: the host's `defaultSlippage`, else 0.5%. */
export function startingSlippage(configured: number | undefined): number {
  return configured === undefined
    ? DEFAULT_SWAP_SLIPPAGE
    : slippageAsSent(configured);
}

/** What the custom box shows when nobody is typing in it: the slippage in
 *  use, or nothing when a preset button already shows it. */
export function customSlippageText(slippage: number): string {
  return SLIPPAGE_PRESETS.includes(slippage) ? "" : String(slippage);
}

function slippageAsSent(slippage: number): number {
  const bps = requestSlippageBps({ slippage });
  if (bps === undefined) throw new Error(`No slippage for ${slippage}`);
  return bps / 100;
}
