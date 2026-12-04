import { apiBase, assertOK, jsonHeaders, rateLimitedFetch } from "./http";
import {
  readJsonBody,
  readObject,
  requireString,
  ResponseShapeError,
} from "./wire";

/**
 * A plain non-negative decimal: what the backend sends, `"0"` for no price or
 * Go's `%.8f`. Trailing text, a sign, an exponent and `Infinity` are refused
 * rather than read as far as `parseFloat` gets.
 */
const DECIMAL = /^\d+(\.\d+)?$/;

/**
 * USD prices from `GET /price/native` and `GET /price/token`. The body is
 * `{ data: { priceUsd, chainId, ... } }` with `priceUsd` a decimal string.
 * A body without it, or with a `priceUsd` that is not a decimal, throws
 * `ResponseShapeError`; a decimal that is not positive throws a plain Error,
 * because that is the backend saying it has no price, which callers may
 * degrade on.
 *
 * Rate limited per API key like the rest of the SDK surface, so a 429 is
 * retried by `rateLimitedFetch`.
 */
async function fetchPriceUsd(path: string, source: string): Promise<number> {
  const response = await rateLimitedFetch(`${apiBase()}${path}`, {
    headers: jsonHeaders(),
  });
  await assertOK(response);
  const body = readObject(await readJsonBody(response, source), source, "body");
  const data = readObject(body.data, source, "data");
  const text = requireString(data, "priceUsd", source, "data.priceUsd");
  const price = Number(text);
  if (!DECIMAL.test(text) || !Number.isFinite(price)) {
    throw new ResponseShapeError(
      source,
      "data.priceUsd",
      "a decimal string",
      text
    );
  }
  if (!(price > 0)) {
    throw new Error(`${source}: priceUsd is not a positive price: "${text}"`);
  }
  return price;
}

/** The chain's native asset, in USD. */
export function fetchNativePriceUsd(chainId: number | string): Promise<number> {
  const query = new URLSearchParams({ chainId: String(chainId) });
  return fetchPriceUsd(`/price/native?${query}`, "GET /price/native");
}

/** One token on a chain, in USD per full token. */
export function fetchTokenPriceUsd(
  chainId: number | string,
  address: string
): Promise<number> {
  const query = new URLSearchParams({ chainId: String(chainId), address });
  return fetchPriceUsd(`/price/token?${query}`, "GET /price/token");
}
