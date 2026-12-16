# ![Trustware SDK](.github/trustware-sdk.svg)

<div align="center">

**Cross-chain deposits and swaps** with a React widget or a headless TypeScript API.

[Docs](https://docs.trustware.io) · [Chains & tokens](https://docs.trustware.io/supported-chains) · [npm](https://www.npmjs.com/package/@trustware/sdk) · [Issues](https://github.com/trustware-io/trustware-sdk/issues)

</div>

## Quick start

```bash
npm install @trustware/sdk viem@^2.52.0
```

The widget supports React and React DOM `>=18.2 <20`. For this Next.js example, [create an SDK key](https://dashboard.trustware.io) and set `NEXT_PUBLIC_TRUSTWARE_API_KEY` in `.env.local`.

Users connect a wallet and choose which token and chain to pay from. The deposit arrives as **USDC on Base**.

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

For [swaps](https://docs.trustware.io/guides/swap-mode), replace the `routes` block with `mode: "swap"`. Users can then choose both tokens and chains.

## Integration guides

| Goal                                                                        | Where to start                                                    |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| [Use your app’s wallet](https://docs.trustware.io/integration/host-wallet)  | Pass `wallet` and `autoDetect={false}` to `TrustwareProvider`.    |
| [Set deposit limits](https://docs.trustware.io/configuration/routes)        | Fix the amount or set a USD range in `routes.options`.            |
| [Customize the widget](https://docs.trustware.io/configuration/theme)       | Set `theme` and override the title and description in `messages`. |
| [Track a deposit](https://docs.trustware.io/events-errors/lifecycle-events) | Use `onSuccess`, `onError`, or `onEvent` in your config.          |
| [Sponsor gas](https://docs.trustware.io/guides/paymasters)                  | Use `@trustware/sdk/smart-account` for eligible ERC-4337 routes.  |

## Build your own UI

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

export async function sendDeposit(
  request: BuildRouteBody,
  confirm: (route: BuiltRoute) => Promise<boolean>
) {
  let reviewed = await Trustware.buildRouteForReview(request);

  while (await confirm(reviewed)) {
    const sent = await Trustware.sendReviewedRoute(reviewed);
    if (sent.kind === "sent") {
      return Trustware.pollStatus(sent.receipt.intentId);
    }
    reviewed = sent.rebuilt;
  }
  return null;
}
```

In `confirm`, show `route.result.route?.estimate` and wait for the user’s decision. If the rebuilt route spends more or exceeds the user’s slippage limit, the loop asks for confirmation again. `sendReviewedRoute` submits the receipt automatically.

</details>

---

[Config](https://docs.trustware.io/configuration/overview) · [Types](https://docs.trustware.io/api-reference/types) · [Errors](https://docs.trustware.io/events-errors/error-handling) · [Upgrade to v2](https://docs.trustware.io/changelog) · [Apache 2.0](./LICENSE)
