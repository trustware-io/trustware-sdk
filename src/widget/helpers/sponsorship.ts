import type { BuildRouteResult, WalletInterFaceAPI } from "../../types";
import { needsErc20Approval } from "./chainHelpers";

/**
 * Review and send must agree about when to defer the router approvals to
 * the smart account. A direct wallet or a fallback still needs them.
 */
export function sponsorshipAttempt({
  route,
  wallet,
  walletAddress,
  fromTokenAddress,
  fallbackChainId,
  disabled,
}: {
  route: Pick<BuildRouteResult, "txReq" | "sponsorship"> | null | undefined;
  wallet: WalletInterFaceAPI | null;
  walletAddress: string | null | undefined;
  fromTokenAddress: string | undefined;
  fallbackChainId: string | number | null | undefined;
  disabled: boolean;
}) {
  const chainId = Number(route?.txReq.chainId ?? fallbackChainId);
  if (
    disabled ||
    !route?.sponsorship?.paymaster ||
    wallet?.type !== "eip1193" ||
    !walletAddress ||
    !Number.isSafeInteger(chainId) ||
    chainId <= 0 ||
    !needsErc20Approval(fromTokenAddress, String(chainId))
  ) {
    return null;
  }
  return { wallet, chainId };
}
