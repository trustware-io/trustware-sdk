# ![Trustware SDK](.github/trustware-sdk.png)

Trustware is a cross-chain orchestration and settlement SDK. Your app sets the destination token, network and optional contract call. Users pay with assets they already hold on supported chains. Trustware handles routing, swaps and settlement.

Use the drop-in React widget or build your own interface with the headless TypeScript SDK.

[Documentation](https://docs.trustware.io) · [Get an SDK key](https://dashboard.trustware.io) · [Supported chains & tokens](https://docs.trustware.io/supported-chains) · [npm](https://www.npmjs.com/package/@trustware/sdk) · [Issues](https://github.com/trustware-io/trustware-sdk/issues)

## What you can build

| Use case                                                                          | What you can do                                                     |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Cross-chain deposits](https://docs.trustware.io/configuration/routes)            | Choose the token and chain your app receives, such as USDC on Base. |
| [Swaps](https://docs.trustware.io/guides/swap-mode)                               | Let users choose both the source and destination tokens and chains. |
| [Payments and checkout](https://docs.trustware.io/guides/fixed-amount)            | Set a fixed amount for a purchase or a range for deposits.          |
| [Vault deposits](https://docs.trustware.io/guides/earn-headless)                  | Help users discover and deposit into supported yield vaults.        |
| [Destination contract calls](https://docs.trustware.io/guides/vault-destinations) | Supply calldata to call a contract with the routed funds.           |
| [Custom interfaces](https://docs.trustware.io/integration/headless-core)          | Build your own route review, signing and status screens.            |
| [Gas sponsorship](https://docs.trustware.io/guides/paymasters)                    | Sponsor gas for eligible smart account transactions.                |

## Quick start

### 1. Install the SDK

```bash
npm install @trustware/sdk viem@^2.52.0
```

The widget supports React and React DOM `>=18.2 <20`.

### 2. Get an SDK key

Create or select a project in the [Trustware Dashboard](https://dashboard.trustware.io). For this Next.js example, add your SDK key to `.env.local`:

```env
NEXT_PUBLIC_TRUSTWARE_API_KEY=your_sdk_key
```

Next.js exposes `NEXT_PUBLIC_` values to the browser. Use only a client-side SDK key here, never a server secret.

### 3. Add the deposit widget

This example sets **USDC on Base** as the destination. Users connect a wallet and choose a supported token and chain to pay from.

```tsx
"use client";

import {
  TrustwareProvider,
  TrustwareWidget,
  type TrustwareConfigOptions,
} from "@trustware/sdk";

const config = {
  apiKey: process.env.NEXT_PUBLIC_TRUSTWARE_API_KEY!,
  routes: {
    toChain: "8453",
    toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  },
} satisfies TrustwareConfigOptions;

export default function Deposit() {
  return (
    <TrustwareProvider config={config}>
      <TrustwareWidget />
    </TrustwareProvider>
  );
}
```

### 4. Enable swap mode (optional)

For [swaps](https://docs.trustware.io/guides/swap-mode), replace the `routes` block with `mode: "swap"`. Users can then choose both tokens and chains.

## Integration guides

| Goal                                                                                     | Where to start                                                                                     |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [Use your app’s wallet](https://docs.trustware.io/integration/host-wallet)               | Pass `wallet` and `autoDetect={false}` to `TrustwareProvider`.                                     |
| [Set deposit limits](https://docs.trustware.io/configuration/routes)                     | Fix the amount or set a USD range in `routes.options`.                                             |
| [Customize the widget](https://docs.trustware.io/configuration/theme)                    | Set `theme` and override the title and description in `messages`.                                  |
| [Track a deposit](https://docs.trustware.io/events-errors/lifecycle-events)              | Use `onSuccess`, `onError`, or `onEvent` in your config.                                           |
| [Sponsor gas](https://docs.trustware.io/guides/paymasters)                               | Use `@trustware/sdk/smart-account` for eligible ERC-4337 routes.                                   |
| [Configure fixed amounts](https://docs.trustware.io/guides/fixed-amount)                 | Lock the USD amount with `routes.options.fixedFromAmount`.                                         |
| [Enable swap mode](https://docs.trustware.io/guides/swap-mode)                           | Set `mode: "swap"` to let users choose the destination.                                            |
| [Build an Earn experience](https://docs.trustware.io/guides/earn-headless)               | Use `vault` for an Earn-supported integration. Discovery alone does not guarantee a deposit route. |
| [Deposit into a custom vault](https://docs.trustware.io/guides/vault-destinations)       | Use `hooks.postHook` when your app encodes the deposit call.                                       |
| [Configure destination calls](https://docs.trustware.io/guides/destination-call-options) | Set up amount patching and a fallback address.                                                     |

## Headless TypeScript SDK

Use `@trustware/sdk/core` to build and review routes, submit transactions and track their status without rendering the React widget.

Initialize the [headless core](https://docs.trustware.io/integration/headless-core) once with `await Trustware.init(config)`, then attach your wallet with `Trustware.useWallet(wallet)`.

<details>
<summary>Review a route, confirm it, and track the deposit</summary>

Pass `fromAmount` in the source token’s smallest unit. For Solana routes, include `slippage` so the SDK can check the route it rebuilds before signing.

```ts
import {
  Trustware,
  type BuildRouteBody,
  type BuiltRoute,
} from "@trustware/sdk/core";

type Receipt = Extract<
  Awaited<ReturnType<typeof Trustware.sendReviewedRoute>>,
  { kind: "sent" }
>["receipt"];

export async function sendDeposit(
  request: BuildRouteBody,
  confirm: (route: BuiltRoute) => Promise<boolean>,
  saveReceipt: (receipt: Receipt) => Promise<void>
) {
  let reviewed = await Trustware.buildRouteForReview(request);

  while (await confirm(reviewed)) {
    const sent = await Trustware.sendReviewedRoute(reviewed);
    if (sent.kind === "sent") {
      const { receipt } = sent;
      try {
        await saveReceipt(receipt);
      } catch (saveError) {
        return { receipt, saveError };
      }
      try {
        const { status } = await Trustware.pollStatus(receipt.intentId);
        return { receipt, status };
      } catch (error) {
        return { receipt, error };
      }
    }
    reviewed = sent.rebuilt;
  }
  return null;
}
```

In `confirm`, show `route.result.route?.estimate` and wait for the user’s decision. The SDK passes the reviewed EVM route to the wallet for signing. For Solana, it rebuilds the route first. If the rebuilt route spends more or exceeds the accepted slippage, the loop asks the user to review it again.

Implement `saveReceipt` to store the full receipt before polling so you can resume tracking after a reload. If saving fails, use the returned `receipt` to retry the save. Do not send the deposit again.

`pollStatus` checks its five-minute default timeout after each status request returns, so a slow request can extend the wait. If the returned `status` is not `success`, `failed`, or `expired`, resume tracking with `Trustware.pollStatus(receipt.intentId)`.

If a status request fails, retry with backoff only for transient errors, such as network interruptions. For a `404`, verify the intent ID before trying again. A tracking error alone does not mean the deposit failed.

`sendReviewedRoute` starts receipt delivery automatically. Use the saved `intentId` and `txHash` to call `submitReceipt` only if automatic delivery has stopped after transient failures and tracking is still pending.

</details>

## Resources

- [Documentation](https://docs.trustware.io)
- [Developer dashboard](https://dashboard.trustware.io)
- [Supported chains and tokens](https://docs.trustware.io/supported-chains)
- [Configuration reference](https://docs.trustware.io/configuration/overview)
- [TypeScript types](https://docs.trustware.io/api-reference/types)
- [Error handling](https://docs.trustware.io/events-errors/error-handling)
- [Changelog and v2 upgrade notes](https://docs.trustware.io/changelog)
- [Report an issue](https://github.com/trustware-io/trustware-sdk/issues)

## License

[Apache 2.0](./LICENSE)
