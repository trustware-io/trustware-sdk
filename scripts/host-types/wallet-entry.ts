// The companion-wallet code (CLAUDE.md, "A wallet app with an account on both
// chain families uses both") is internal. Each @ts-expect-error is a way a
// host must not be able to reach it.
import { walletManager } from "@trustware/sdk/wallet";
// @ts-expect-error internal to the SDK's own wallet code
import { replaceConnectedExtensionWallet } from "@trustware/sdk/wallet";
// @ts-expect-error not public API
import { switchToCompanion } from "@trustware/sdk/wallet";
// @ts-expect-error not public API
import { companionAddress } from "@trustware/sdk/wallet";
// @ts-expect-error not public API
import type { CompanionSwitch } from "@trustware/sdk/wallet";
// @ts-expect-error not public API
import type { CompanionAddress } from "@trustware/sdk/wallet";
// @ts-expect-error not re-exported from the package root either
import { switchToCompanion as rootSwitchToCompanion } from "@trustware/sdk";

// @ts-expect-error walletManager has no companion member
void walletManager.companion;
// @ts-expect-error walletManager has no companion member
void walletManager.switchToCompanion;
// @ts-expect-error walletManager has no companion member
void walletManager.companionAddress;

// What hosts do use is still there.
void walletManager.connectDetected;
void walletManager.snapshot;

export type Unreachable = [CompanionSwitch, CompanionAddress];
export const unreachable = [
  replaceConnectedExtensionWallet,
  switchToCompanion,
  companionAddress,
  rootSwitchToCompanion,
];
