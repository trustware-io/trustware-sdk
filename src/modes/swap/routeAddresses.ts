import type { BuildRouteBody } from "src/core/routes";

/** The sender and the recipient a route was, or is to be, built for. */
export type RouteAddresses = Pick<BuildRouteBody, "fromAddress" | "toAddress">;

/**
 * Whether a held route was built for these addresses. A route moves funds
 * from one sender to one recipient, and the quote for a changed address
 * arrives only after a debounce, so a held route can be for the address the
 * user has just replaced.
 */
export function routeIsForAddresses(
  request: RouteAddresses,
  current: RouteAddresses
): boolean {
  return (
    request.fromAddress === current.fromAddress &&
    request.toAddress === current.toAddress
  );
}
