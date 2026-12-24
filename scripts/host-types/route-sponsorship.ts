// Both route API versions return the same unsigned hint. Check the published
// declarations, including that signed fields cannot creep back as optional.
import type {
  BuildRouteResponse,
  BuildRouteResult,
  RoutePlan,
  RouteSponsorship,
} from "@trustware/sdk";

type Hint = { paymaster: string; entryPoint: string; chainId: string };
declare const hint: Hint;
export const sponsorship: RouteSponsorship = hint;
export const fields: Record<keyof RouteSponsorship, string> = hint;

declare const result: BuildRouteResult;
declare const response: BuildRouteResponse;
declare const plan: RoutePlan;
export const hints: (Hint | undefined)[] = [
  result.sponsorship,
  response.sponsorship,
  response.data?.sponsorship,
  plan.sponsorship,
];

// @ts-expect-error Only the final UserOperation can have a signing request.
void result.sponsorship?.requestId;
// @ts-expect-error A route never supplies a signed paymaster blob.
void result.sponsorship?.paymasterAndData;
