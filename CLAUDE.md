# Trustware SDK

React provider, widget, and headless API for cross-chain bridging and top-up routes.

## Development Commands

**CRITICAL: Always build with local backend URL during development:**

```bash
TRUSTWARE_API_ROOT=http://localhost:8000 npm run build
```

Other commands:

```bash
npm install               # Install dependencies
npm run dev               # Watch mode (rebuilds on changes) - NOTE: doesn't set API URL
npm run build:local       # Build against http://localhost:8000
npm run build:staging     # Build against the staging API
npm run validate          # Full validation (typecheck + lint:strict + format:check)
npm run test:unit         # Unit tests (scripts/run-unit-tests.mjs)
npm run test:widget-smoke # Builds, then runs the widget flow smoke test
npm run check:surface     # Assert the public export surface hasn't drifted
npm run check:host-types  # After a build: typecheck scripts/host-types against dist
npm run test:dist         # After a build: entries share one copy of each module (BVT-494)
npm run size              # Report gzipped size per entry point
npm run size:check        # Same, but fails when an entry exceeds its budget
```

Bundle size is budgeted **per entry**, not as one number — `size-limit` in
`package.json` sets each one, and react/react-dom/viem/wagmi/rainbowkit/
walletconnect/qrcode/radix-ui are excluded as external. Current budgets:
smart-account 65 KB, wallet 525 KB, core 540 KB, widget and full SDK 665 KB
(all gzipped).

## Release Process

Publishing is **tag-driven**. Branch pushes never publish — pushing a version tag is what cuts a release. Two npm packages are published from this repo:

| Tag                | Package                  | Dist-tag  | Environment      |
| ------------------ | ------------------------ | --------- | ---------------- |
| `v1.2.3`           | `@trustware/sdk`         | `latest`  | `npm-production` |
| `v1.2.3-staging.5` | `@trustware/sdk-staging` | `latest`  | `npm-staging`    |

`@trustware/sdk-staging` holds only staging builds, so its `latest` is the
newest staging build. It used to publish under a `staging` dist-tag, which
left `latest` on the 0.0.0 placeholder that npmjs.com and a bare `npm i`
resolve to.

An explicit `--tag latest` skips npm's own refusal to move `latest` backward,
so `publish-staging` runs one at a time (`concurrency: publish-staging`) and
fails before building when its version is not above every published one
(`scripts/assert-version-advances.mjs`, tested by `npm run test:publish-guard`).
A staging tag below the newest published build will never publish; cut a new
one instead.

### Automated release (recommended)

Use the **Release** workflow (`.github/workflows/release.yml`) — GitHub Actions → Release → Run workflow → enter version (e.g. `1.1.8` or `1.1.8-staging.1`). It picks the branch from the version pattern, runs `npm version`, commits, pushes the branch, and pushes the tag. The tag push triggers `publish.yml`.

It does **not** merge staging → main. For a production release: merge staging → main yourself, then run the workflow with the production version — `CHANGELOG.md` is regenerated automatically (see below).

### Changelog automation

`cliff.toml` configures [git-cliff](https://git-cliff.org) to generate Keep-a-Changelog entries from Conventional Commits. On production releases (`X.Y.Z`), the Release workflow runs git-cliff and commits the updated `CHANGELOG.md` alongside the version bump. Staging tags are skipped (`skip_tags` in `cliff.toml`), so their commits roll into the next production release section. `publish.yml` also creates a GitHub Release for every published tag with git-cliff-generated notes (staging releases marked as prereleases).

Commits that aren't Conventional Commits are **not** dropped — they land under an `### Other` heading. Prefix with `feat:`/`fix:`/`chore:` to get a properly grouped entry instead; merge and `chore(release):` commits are skipped entirely.

Preview locally before cutting: `git-cliff --tag v1.2.3 --unreleased` (for a version not yet tagged) or `git-cliff --latest` (for the newest existing tag). Note the distinction — `--unreleased` matches nothing once the tag exists, which is why `publish.yml` uses `--latest`.

### Bumping the version

**ALWAYS use `npm version` — never hand-edit `package.json`.** `npm version` updates both `package.json` and `package-lock.json` atomically. Hand-editing leaves `package-lock.json` stale, which makes `npm ci` (used in both CI and publish workflows) fail, and silently ships a lockfile whose top-level `version` lies about the release.

```bash
npm version 1.2.3 --no-git-tag-version          # production
npm version 1.2.3-staging.5 --no-git-tag-version # staging
```

If you've already hand-edited `package.json`, recover with:

```bash
npm install --package-lock-only --ignore-scripts
```

### Cutting a production release

```bash
# Bump version (updates package.json AND package-lock.json)
npm version 1.2.3 --no-git-tag-version
git commit -am "chore(release): v1.2.3"
git push origin main

# Tag and push
git tag v1.2.3
git push origin v1.2.3
```

The publish workflow runs `publish-production`, verifies the tag matches `package.json`, builds against the production API, and publishes `@trustware/sdk@1.2.3`.

### Cutting a staging release

```bash
# From the staging branch — bump first so package.json matches the tag
npm version 1.2.3-staging.5 --no-git-tag-version
git commit -am "chore(release): v1.2.3-staging.5"
git push origin staging

git tag v1.2.3-staging.5
git push origin v1.2.3-staging.5
```

The publish workflow runs `publish-staging`, rewrites the package to `@trustware/sdk-staging` with version `1.2.3-staging.5`, builds against the staging API, and publishes.

### Why tag-driven (not branch-driven)

`workflow_run` jobs execute in the repo's default-branch context, not the upstream workflow's `head_branch`. Combined with environment deployment-branch policies, that meant a CI success on `main` couldn't deploy to `npm-production` because the run's actual ref was the default branch (`staging`). Tag pushes run in the tag's context, which the `npm-production` environment allows via tag-pattern policies (`v*` for prod, `v*-staging.*` for staging).

### npm trusted publishing

Each npm package's trusted-publisher config references the matching GitHub environment (`@trustware/sdk` ↔ `npm-production`, `@trustware/sdk-staging` ↔ `npm-staging`). Mismatch returns 404 from npm publish.

### Build-time secrets

`TRUSTWARE_API_ROOT` and `TRUSTWARE_WALLETCONNECT_PROJECT_ID` are sourced from Doppler (`trustware-sdk` project, `stg`/`prd` configs) and synced to the matching GitHub environment. Do **not** add a `prepublishOnly` script — npm runs it during `npm publish` after the workflow's package.json rewrite, with no env scoping, baking empty secrets into the bundle.

## Local Development with Example Webapp

When developing the SDK locally and testing with the example-webapp, use `npm link`:

```bash
# Use nvm to avoid permission issues with global npm link
nvm use 22

# In trustware-sdk directory - create the link
cd /path/to/trustware-sdk
npm link

# In example-webapp directory - consume the link
cd /path/to/example-webapp
npm link @trustware/sdk

# Start SDK in watch mode (terminal 1)
cd /path/to/trustware-sdk
npm run dev

# Start example-webapp (terminal 2)
cd /path/to/example-webapp
npm run dev
```

**Important**: After running `npm install` in the example-webapp, the symlink may be replaced with the published package. Re-run `npm link @trustware/sdk` to restore the local link.

## Local Development with Next.js Apps

Next.js 16+ with Turbopack requires additional configuration to work with npm-linked packages outside the project directory.

```bash
# Use nvm to avoid permission issues with global npm link
nvm use 22

# Create the global link from SDK directory
cd /path/to/trustware-sdk
npm link

# Link in the Next.js app
cd /path/to/next-app
npm link @trustware/sdk
```

**CRITICAL**: Next.js 16 Turbopack doesn't resolve symlinked packages outside the project root by default. You MUST configure `outputFileTracingRoot` to point to a parent directory that contains both projects:

```typescript
import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  transpilePackages: ["@trustware/sdk"],
  // Required for npm link - points to common parent of this project and linked SDK
  outputFileTracingRoot: path.join(__dirname, "../../"),
};

export default nextConfig;
```

Without `outputFileTracingRoot`, you'll get "Module not found: Can't resolve '@trustware/sdk'" errors even though the symlink exists and resolves correctly. This is because Turbopack restricts module resolution to the project root for caching and performance reasons.

**Sources**:

- [Next.js 16's Turbopack breaks npm link](https://steveharrison.dev/next-js-16s-turbopack-breaks-npm-link/)
- [GitHub Issue #77562](https://github.com/vercel/next.js/issues/77562)

## Pointing SDK to Local Backend

**ALWAYS use this command when building during local development:**

```bash
TRUSTWARE_API_ROOT=http://localhost:8000 npm run build
```

The API URL is baked in at build time. Default is `https://api.trustware.io` (production).
If you run `npm run build` without the env var, the SDK will call production APIs!

## Architecture

> The widget formerly lived under `src/widget-v2/`; it is now `src/widget/`. There is no `widget-v2` directory anymore (the exported component is still internally named `TrustwareWidgetV2` and aliased to `TrustwareWidget` in `src/widget/index.tsx`).

### Entry Point

- `src/index.ts` — single barrel. Re-exports: `Trustware`/`TrustwareCore` (core facade), `TrustwareProvider`/`useTrustware`, `TrustwareWidget`, `TrustwareError`, wallet helpers (`walletManager`, `useWalletDetection`, `WagmiBridge`, `useWagmi`, …), `RateLimitError`, plus `./identity`, `./validation/address`, `./types`, `./constants`.

### Core Facade (`src/core/`)

`Trustware` (type alias `TrustwareCore`) is a plain object facade — the headless API. Key surface (`src/core/index.ts`):

- **Lifecycle**: `init(config)` (loads config into `TrustwareConfigStore` + validates the API key once via `validateSdkAccess`), `getConfig()`, `useWallet(w)`, `autoDetect(timeoutMs)`.
- **Config setters**: `setDestinationAddress/Chain/Token`, `setTheme`/`getTheme` (toggle the widget's light/dark/system mode at runtime, e.g. from a host app's own theme toggle), `addIdentityAddress`, `resolveAddressForChain`, `getWallet`, `getIdentity`, `getAddress`.
- **REST** (`core/routes.ts`, `core/balances.ts`): `buildRoute`, `buildDepositAddress`, `submitReceipt`, `submitStepReceipt`, `getStatus`, `pollStatus`, `getBalances`, `getBalancesByAddress`, `getBalancesByAddressStream`.
  - `buildRoute` takes a full `BuildRouteBody` — `fromChain`, `toChain`, `fromToken`, `toToken`, `fromAmount`, `fromAddress`, `toAddress` are all **required**; it does not fall back to the provider config. `fromAmount` is in the source token's smallest unit (`fromAmountUsd` carries the USD figure). Optional `hooks.postHook` does bridge-and-call; `buildRoute`/`buildDepositAddress` run `assertValidPostHook` on it internally. That helper is defined in `src/core/routes.ts` and re-exported from both the package root and `./core`, so hosts can validate a hook before building.
  - There is **no** `getQuote` — the estimate comes back on the route (`route.route?.estimate`, `route.finalExchangeRate`).
  - `buildRouteForReview` / `sendReviewedRoute` (`core/signTimeRoute.ts`) are the review-then-send pair: they rebuild a Solana route right before signing. See "Solana routes are built at sign time".
  - `getStatus` parses the `/route-intent/{id}/status` body with `parseTransactionStatus` (`src/core/statusWire.ts`). See "API version and response parsing" below for the wire names and the one place the SDK's names differ from them.
- **Validation**: `validateAddressForChain`, `validateRouteAddresses`.
- **Data hooks** (`core/useChains.ts`, `core/useTokens.ts`): `useChains`, `useTokens`.
- **Tx** (`core/tx.ts`): `sendRouteTransaction`, `runTopUp`. `runTopUp` builds and sends in one go, so its Solana transaction is already fresh. Widget flows don't call `sendRouteTransaction` directly; they go through `core/signTimeRoute.ts` (see "Solana routes are built at sign time"). `runTopUp({ fromAmount, ... })` resolves the rest from config, sends, submits the receipt, and polls — it resolves to the `Transaction` that `pollStatus` returns (read `sourceTxHash`/`destTxHash`; there is no `txHash` field).

There is **no** event-emitter on the facade (`Trustware.on` does not exist). Events reach the host through `config.onEvent`.

- **Route value guard** (`core/routeValue.ts`): `buildRoute`, `buildDepositAddress` and `sendRouteTransaction` all run `assertRouteDeliversValue`, which throws a `RouteError` (`code: "fees_exceed_output"`, one `declined` provider outcome with the same code, `status: 0`) when `toAmountUsd − totalFeesUsd < 0`. The backend ranks on that `net_usd` but never sends it or rejects on it, so the SDK recomputes it from the estimate. Fails open when either USD figure is missing. Lives in core, not a mode, so every consumer gets the same verdict; `mapError` maps the code to category `"fees_exceed_output"`.
- Other core modules: `http.ts` (fetch wrapper + retry/rate-limit, exports `RateLimitError`), `routeError.ts` (structured `RouteError` + code vocabularies; provider outcomes are `declined` / `failed` / `rejected`, the last being a 400 `invalid_address` verdict that `mapError` maps to category `"invalid_address"`), `forex.ts`, `registryClient.ts`, `sdkRpc.ts`.

### API version and response parsing (BVT-450)

The SDK speaks `/api/v2` only. The backend's v2 is v1 with every JSON field in
camelCase (spec: quicklinks_v1 `docs/plans/2026-11-12-bvt-450-camelcase-api-v2.md`,
section 3 is the field list). `/api/v1` is frozen and sunsets on 2027-03-31.

- **One version constant.** `API_VERSION` (`src/constants.ts`) is the only place
  a version is spelled. `apiBase()` (`src/core/http.ts`) is the root, the prefix
  and that version, and every request URL, the registry's included, is
  `${apiBase()}/<path>`. `apiVersion.test.ts` fails if a source file appends a
  version of its own.
- **Parse at the HTTP boundary, once.** `src/core/wire.ts` holds the readers
  (`requireString`, `optionalNumber`, ...) and `ResponseShapeError`, which names
  the endpoint, the field and what arrived. The parsers that use them:
  `parseTransactionStatus`, `parseExecutionStep`, `parseStepReceiptResult`
  (`statusWire.ts`), `parseCommitResult` (`receipt.ts`), the balance parsers
  (`balances.ts`) and `fetchNativePriceUsd`/`fetchTokenPriceUsd` (`prices.ts`).
  Past them, code reads typed SDK values and never a wire key.
- **One error for a broken response (ruling 2026-12-04).** `ResponseShapeError`
  is the only error a response that breaks the contract throws, with
  `source`, `field` and `received`. It replaces `RouteResponseError`, which
  1.1.18 to 1.1.20-staging.1 threw for a route's bad `expiresAt` or `Date`
  header: the two meant the same thing, and a host had to test both. The
  route expiry parsers (`routeExpiry.ts`) now throw it with `source`
  naming the endpoint and the intent and `field` `"expiresAt"` or `"Date"`
  (the header). It is exported from the package root and `./core`, beside
  `RouteExpiredError`. The class name and those three properties are public;
  the message text is not. Signed off as a breaking change: a host that
  checked `instanceof RouteResponseError` checks `ResponseShapeError`.
- **No v1 fallback, no dual reading.** A missing required field throws; a v1
  spelling is not looked up. A payload field the SDK's type does not name is not
  carried onto the result.
- **Where the SDK's name is not the wire's.** `Transaction` keeps the names it
  had: `createdDate`/`updatedDate` for `createDate`/`updateDate`,
  `quoteToAmountUSD`, `approvedSponsoredGasUSD`, `gasSponsoredUSD`,
  `actualSponsoredGasUSD` and `isGMPTransaction` for the wire's `...Usd` and
  `isGmpTransaction`. The tables in `statusWire.ts` are the one place that says so.
- **What the SDK does not read.** The error body's `requestId`, `retryAfter` and
  `requiredScope` (the 429 wait comes from the `Retry-After` header), the
  `/sdk/validate` body (a 200 is the validation), and the `min_raw`/`max_conc`
  query parameters of the wallet scan, which the SDK never sends.
- **Values do not change.** Status strings, error codes, enum values and the
  contents of provider payloads (`transactionRequest`, `statusRaw`, `routePath`,
  `routeStatus`, a step's `detail`) are the same on both versions.

### Provider (`src/provider.tsx`)

`TrustwareProvider` props: `config: TrustwareConfigOptions` (required), `wallet?`, `autoDetect = true`. On mount it runs `Trustware.init(config)`, attaches a passed wallet or `autoDetect`s one, and tracks `status: "idle" | "initializing" | "ready" | "error"`. `useTrustware()` returns `{ status, errors, core, emitError, emitSuccess, emitEvent, revalidate }`. The provider bridges `config.onError` / `onSuccess` / `onEvent` callbacks to the emit helpers.

`TrustwareConfigOptions` (`src/types/config.ts`) is a union discriminated on `mode`: `apiKey`, `mode?` (`"deposit"` default — `routes` required; `"swap"` — `routes` optional), `routes { toChain, toToken, fromToken?, fromChain?, fromAddress?, toAddress?, defaultSlippage?, options? }`, `autoDetectProvider?`, `theme?` (`"light" | "dark" | "system"`, default `"system"` — a **mode string, not a palette object**), `messages?`, `retry?` (observability callbacks only — the limit is server-side), `walletConnect?`, `features?` (`tokensPagination`, `balanceStreaming`, `swapMode`, `swapDefaultDestToken`, `swapLockDestToken`, `swapAllowedDestTokens`), `onError/onSuccess/onEvent`.

### Widget (`src/widget/`)

- `index.tsx` — exports `TrustwareWidget` (= internal `TrustwareWidgetV2`).
- `pages/` — `Home`, `SelectToken`, `CryptoPay/` (deposit/amount flow + `RouteQuoteLoader.tsx`), `Processing`, `Success`, `Error`.
- `state/deposit/` — navigation + wallet/token state hooks (`useDepositNavigationState`, `useWalletTokenState`, `useWalletConnect`, `useWalletSessionState`, `useThemePreference`, `types.ts`).
- `features/` — feature folders (`amount`, `route-preview`, `token-selection`, `transaction`, `wallet`). Domain logic and view-model hooks live here, not in `pages/`.
- `app/` — shell plumbing: `WidgetRouter.tsx`, `WidgetPersistence.ts`, `WidgetShellOverlays.tsx`, `widgetSteps.ts`.
- `components/`, `hooks/`, `context/`, `data/` (`popularChains.json`, `featuredAssets.json`), `helpers/`, `lib/` (`mapError.ts` — maps backend/route errors → user-facing messages for the Error page; `utils.ts`), `styles/`, `utils/`, `__tests__/`. `components/` is shell UI and reusable primitives; it should not import SDK orchestration code.

### No Google Analytics (BVT-477, 2026-11-25)

The SDK loads no Google Tag Manager container and reports nothing to Google
Analytics. The ticket's reason: "We now use our own analytics".
`useGTM`, `useGTMTracker`, `WidgetAnalytics`, the `payment_initiated` /
`payment_completed` / `token_approval_initiated` GA4 events and the
`TRUSTWARE_GTM_ID` build setting were deleted, along with the backend's
BigQuery queries that read them. Do not add a GTM, gtag or `dataLayer` call
back. Hosts still get `transaction_started` / `transaction_success` and the
rest of `TrustwareEvent` through `onEvent`; that stream never left the page
and is unchanged.

**Breaking change to the public API (signed off 2026-11-25: "Remove both
outright").** `features.shouldAllowGA4` is gone from `FeatureFlags` and
`ResolvedFeatureFlags`, and `GTM_ID` is no longer exported from the package
root or `./constants`. A TypeScript host that still sets the flag gets an
excess-property error and deletes the line; at runtime an unknown feature
key is ignored, so a JavaScript host needs no change. The alternative, keeping
the flag as a deprecated no-op, was offered and declined.

### Widget Navigation (real flow)

`src/widget/state/deposit/useDepositNavigationState.ts` is a history-stack navigator, **not** the old 8-state machine. Steps (`NavigationStep`):

```
home → select-token → crypto-pay → processing → success | error
```

`goBack()` pops the history stack; `resetNavigation()` returns to `home`.

### Solana routes are built at sign time

Ruling (2026-10-16): when a route's transaction is Solana, the SDK builds
the route again right before it asks the wallet to sign. It doesn't sign
the route the user reviewed. If it can't produce a fresh transaction, it
fails loudly and sends nothing.

Why: `execution.transaction.data` on a Solana route is a serialized v0
transaction whose recent blockhash is valid for roughly 60–90 s, and the
backend mints it when the route is built. The user can sit on the review
screen for any length of time, and `sendSerializedTransaction`
(`src/wallets/solana.ts`) sends with `skipPreflight: true`, so an expired
transaction is accepted by the wallet and then dropped by the network
without a trace. Real-wallet testing on 2026-10-16 lost two Mayan swaps
this way (30 s and 2 min between build and sign). EVM transactions carry no
expiry, so EVM routes are sent as reviewed.

Rules that follow from it:

- One core chokepoint does the rebuild for every widget flow (deposit and
  swap), keyed on `isSerializedSolanaTxRequest`, so no flow can send a
  reviewed Solana route by forgetting a step. It lives in
  `src/core/signTimeRoute.ts`: `routeForSigning` decides what to sign
  (rebuilding a Solana route) and returns a branded `SignableRoute`, which
  is the only route `sendSignableRoute` accepts, beside the reviewed
  `BuiltRoute` it rebuilds from if signing outlasts the blockhash. `sendReviewedRoute` is the
  two in one call, for hosts. Widget flows call `routeForSigning` and
  then send through `sendSignableRoute` or the smart-account override, so
  the override also only ever gets a cleared route. ESLint forbids
  `sendRouteTransaction` and `buildRoute` under `src/widget/` and
  `src/modes/`.
- The rebuild repeats the exact request that built the reviewed route, so
  a route always travels with its request: `BuiltRoute` pairs them, and
  only `buildRouteForReview` can make one.
- A rebuild that comes back materially worse stops and goes back to review
  with the rebuilt amounts shown. It is never sent silently. Material means
  the rebuilt `toAmount` is below the reviewed `toAmount` less the slippage
  the user accepted for that request, or the rebuilt `fromAmount` is above
  the reviewed one. A change inside those bounds is sent without
  re-review. `findMaterialRouteChange` holds the definition; the floor is
  rounded up to a whole base unit. Swap mode returns to its review screen
  with a notice, and deposit mode stays on Confirm Deposit with the rebuilt
  amounts and a relabelled swipe.
- Each build issues its own intent. The receipt and status tracking follow
  the route that was actually signed. The reviewed route's intent is never
  reported as sent; it stays an ordinary abandoned intent. The SDK can't
  retire it: checked 2026-10-16 against quicklinks_v1 `origin/staging`
  (9ee84dc1), the SDK's `/route-intent` API has only `receipt`,
  `steps/:index/receipt` and `status`, and `intent_status` has no cancelled
  or superseded value. The status poller's `HasSupersedingIntent` is
  server-internal and covers only orphaned EVM approve steps. Retiring the
  reviewed intent needs a backend endpoint first, so each Solana confirm
  leaves one extra `created` intent.
- A failed rebuild is an error. Nothing is sent, and the stale route is
  never sent as a fallback.
- The SDK never rewrites a transaction's blockhash. Some Solana paths carry
  server signatures over the message, and a new blockhash would invalidate
  them.
- `skipPreflight: true` stays. It isn't what lets a transaction expire;
  the delay between build and sign is.
- A `lastValidBlockHeight` on the route response (if the backend adds one)
  is not relied on.

Swap mode already rebuilt at confirm before this ruling (af5e6ee), but it
fell back to the stale route when the rebuild failed, and it sent a worse
rebuild without re-review. Deposit mode never rebuilt.

**EVM routes are not rebuilt at confirm (ruling 2026-10-17).** A rebuild of
every route at confirm, EVM included, was proposed on 2026-10-17 (SDK PR
#142's first version) and withdrawn the same day. The ruling: EVM routes are
sent as reviewed, as above. Quote freshness on the review screen is the job
of the countdown refresh (`routes.options.routeRefreshMs`), not of a
rebuild at confirm. The Solana rebuild
stays, because it isn't a quote refresh: a Solana transaction's blockhash
lives about 31 s, and a transaction signed after it expired never lands.
Don't extend `routeForSigning`'s rebuild to EVM without a new ruling.

**Host API (signed off 2026-10-16).** `sendRouteTransaction` can't apply
the rule for a host: it gets only a `BuildRouteResult`, not the request that
built it, and returns a bare hash, so it can't rebuild or report the new
intent. The user approved exposing the widget's pair instead, exactly as
follows, with `sendRouteTransaction` unchanged:

- `Trustware.buildRouteForReview(request)` and
  `Trustware.sendReviewedRoute(reviewed, chainId?, options?)`, also exported
  by name from `@trustware/sdk/core`. `options` is
  `SendRouteTransactionOptions`.
- The types `BuiltRoute`, `ReviewedRouteSend` and `MaterialRouteChange`,
  exported from `@trustware/sdk/core`. They are not re-exported from the
  package root.

Hosts that send Solana routes should build with `buildRouteForReview` and
send with `sendReviewedRoute`. A host that holds a route while the user
reads it and then calls `sendRouteTransaction` can send an expired
transaction that the network drops without an error. `sendReviewedRoute`
returns `sent` with the receipt to submit, which names the rebuilt intent,
or `route_changed` with the rebuilt route to show for review. For an EVM
route the pair behaves like `buildRoute` plus `sendRouteTransaction`.

### Quote refresh countdown (`routeRefreshMs`)

Ruling (2026-10-17): the widget keeps auto-refreshing the quote on the
review screen when its countdown runs out, at the interval the host sets in
`routes.options.routeRefreshMs`, in both modes.

- **One interval, parsed once.** `resolveConfig` (`src/config/merge.ts`)
  resolves `routeRefreshMs` through `resolveRouteRefreshMs`
  (`src/config/routeRefresh.ts`). Both modes read the resolved
  `config.routes.options.routeRefreshMs`; neither parses it again. Deposit
  mode's `CryptoPay` used to parse it itself and swap mode ignored it,
  counting down a hardcoded 60 s.
- **Default: 60 000 ms, for both modes** (`DEFAULT_ROUTE_REFRESH_MS`).
  That was swap mode's countdown, so swap is unchanged. Deposit mode used
  to have no default and never refreshed unless the host set the option;
  it now refreshes every 60 s by default. One default was chosen over
  keeping two because the modes show the same quote with the same
  staleness, and 60 s because it is the behaviour the countdown UI was
  built around.
- **Invalid values are a config error, not a silent default.** Anything
  but a number from 1 to 2 147 483 647 ms is refused at `init` with
  `INVALID_CONFIG` and an exact message naming the value. That includes
  0, negatives, `NaN`, `Infinity` and numeric strings. Deposit mode used
  to ignore such values silently (no refresh at all). The upper bound is
  the largest delay `setTimeout`/`setInterval` hold: browsers run a longer
  one at once, which would refresh in a tight loop.
- **The ring and its warning follow the interval.** Swap mode's countdown
  ring fills over `routeRefreshMs`, turns to the warning colour for the
  last sixth of it, and refetches when it runs out
  (`quoteCountdown`, `src/widget/lib/quoteCountdown.ts`). A sixth keeps
  today's 10 s warning at the 60 s default and scales with the interval,
  so a 10 s interval doesn't sit in the warning colour throughout, as a
  fixed 10 s would.
- **The countdown is what keeps a quote fresh; a confirm never races
  it.** EVM routes are not rebuilt at confirm (see "Solana routes are
  built at sign time"), so the countdown refresh is the only thing keeping
  the review screen's quote current, and the route the user confirmed is
  the route that is sent (a Solana one is rebuilt at sign time, for its
  blockhash). A refresh must therefore never replace that route mid-send:
  the countdown never refreshes during a confirm, and a refresh that was
  already in flight when the user confirmed is discarded. Swap mode's
  `useSwapRoute` tags every fetch with a generation (`RequestGeneration`,
  `src/widget/lib/requestGeneration.ts`); confirming, clearing or adopting
  a rebuilt route starts a new generation, so an older fetch can't land
  afterwards. Deposit mode pauses its refresh while `transactionStatus` is
  `confirming` and aborts a build that is still debouncing.

### Solana transactions: the SDK sends and rebroadcasts them

Ruling (2026-10-16, revised and signed off the same day): for a Solana
route transaction, the wallet only signs. The SDK sends the signed
transaction itself and rebroadcasts the same signed bytes until the
signature confirms, the transaction fails, or its blockhash stops being
valid. A timer is never a stop condition.

Why: real-wallet testing on 2026-10-16 sent four Solana-source swaps
through Phantom's `signAndSendTransaction` (`skipPreflight: true`, one
broadcast, no retry). None reached the network, after 30 s, 2 min, 2 min
and 41 s in the popup. Fresh builds had 149–150 blocks (about 55 s) of
headroom, so the build wasn't the problem: a single unretried broadcast
gets dropped, and with preflight skipped nothing reports it. Mayan's own
app does what Solana apps normally do: the wallet only signs, and the app
sends and rebroadcasts.

The flow, in one chokepoint: `toSolanaWalletInterface`'s
`sendSerializedTransaction` in `src/wallets/solana.ts`, which replaced
`waitForSolanaConfirmation` with `broadcastUntilSettled`
(`src/wallets/solanaBroadcast.ts`) over the existing
`sendSolanaSerialized` / `getSolanaTxStatus` proxy calls, plus
`getSolanaBlockhashValid` (`src/core/sdkRpc.ts`). The loop has its own
module only because `solana.ts` is re-exported whole by the public
`./wallet` entry:

1. The wallet signs. Wallet Standard and injected-provider wallets both
   prefer `signTransaction`. `signAndSendTransaction` is the fallback only
   for a wallet without `signTransaction`, keeps its -32603 retry, and gets
   no rebroadcast (the SDK never holds those bytes).
2. The signature is the transaction's own first signature, and the stop
   condition's blockhash is its `recentBlockhash`, both read from the
   signed bytes. Neither is taken from an RPC answer.
3. The first send preflights (`skipPreflight: false`): a transaction that
   can't succeed fails at once with the simulation's error, instead of
   being rebroadcast until it expires. The backend sends through its own
   RPC pool at the commitment it built with, so the lagging-node false
   failures that made the wallet path skip preflight mostly don't apply.
4. Then, about every 2 s, it polls `tx-status` and rebroadcasts the same
   bytes with `skipPreflight: true`, until one of these facts holds:
   - `success`: done.
   - `failed`: the transaction landed with an `err`. That error is
     surfaced, with no retry.
   - `blockhash-valid` answers `false`: no more sends. It reads
     `tx-status` again, since the transaction may have landed at the last
     moment. While that reads `pending`, it keeps reading without
     sending. `not_found` fails with an exact "expired before inclusion"
     error.
   An "already processed" answer to a rebroadcast is not an error; polling
   continues. The proxy codes the loop acts on live in one constant,
   `SDK_RPC_CODES` in `src/core/sdkRpc.ts`, read through `hasSDKRPCCode`.
5. The receipt goes to the backend once, with that signature, as soon as
   the first send is accepted (see "never lose the receipt" below).

The stop condition works for every provider's Solana transaction (Mayan,
Relay, LiFi, Squid and deposit transfers alike), because every one of
them carries its blockhash. The route's `lastValidBlockHeight` was
withdrawn and isn't read.

Proxy contract (quicklinks_v1 `stephen/bvt-280-mayan-blockhash-rent`,
7b9cc7cf). Both endpoints sit in the SDK RPC group (SDK API key, `rpc`
scope) and use its envelope: `{"success": true, "data": …}`, or
`{"success": false, "error": {"code", "message", "context"}}`.

- `GET /v2/sdk/rpc/solana/blockhash-valid?chainId=<chain>&blockhash=<base58>`,
  with the same `chainId` as `send-serialized`. 200 carries
  `data.valid`, from `isBlockhashValid` at `processed`. 400 is
  `INVALID_REQUEST`, `UNSUPPORTED_CHAIN_TYPE` or `CHAIN_NOT_FOUND`. 503
  `RPC_CALL_FAILED` is transient: the next iteration checks again, and it
  is never read as invalid or expired.
- `POST /v2/sdk/rpc/solana/send-serialized` with
  `{chainId, serializedTransaction, skipPreflight?}` (left out means
  `false`). 409 `ALREADY_PROCESSED` (with `context.signature`) and 503
  `BROADCAST_FAILED` both keep a rebroadcast loop going. On the first,
  preflighted send, `BROADCAST_FAILED` is the simulation's or the
  broadcast's real failure and is surfaced with its message.

A `tx-status` 503 `RPC_CALL_FAILED` is transient too (ruled 2026-10-16;
see "never lose the receipt" below). Anything else stops the loop with an
error that names the signature, since the transaction may still land: a
`tx-status` or validity read with any other code, or a rebroadcast
refused with any other code.

### Solana: one automatic re-sign when signing took too long

Ruling (2026-10-16): when the user takes so long to sign that the
transaction's blockhash has expired, the SDK rebuilds the route and asks
the wallet to sign once more, automatically, instead of failing.

Why: on 2026-10-16 the sign-then-send flow above worked end to end on
mainnet (transaction `5UikQ2…4Ph`, signed in 4 s, 0.826662 USDC landed).
But block height advances about 4.77 per second, so a blockhash lives
only about 31 s, and a 42 s signature failed its first send with
`BlockhashNotFound`. Rebuilding at confirm can't help with time spent in
the wallet; only a fresh build after signing can.

The rules:

- After the wallet returns the signed bytes and before the first send,
  the SDK checks `blockhash-valid` on the transaction's own blockhash.
- If that reads invalid, or the first send answers 409
  `BLOCKHASH_NOT_FOUND`, nothing was sent. The SDK rebuilds through the same sign-time path
  (`buildRoute` with the same request) and runs the same material-change
  check. A material change goes back to review, as it does at confirm.
  Otherwise the wallet is asked to sign the rebuilt route, with a message
  for the second prompt: "That took a little long, so we refreshed the
  route. Please approve again."
- Exactly one automatic retry per confirm. If the second signature has
  also expired, the send fails with the exact "expired before inclusion"
  error. It never loops, and never asks a third time.
- The receipt is posted only for the transaction actually sent. The first
  route's intent stays an ordinary abandoned one.
- `BLOCKHASH_NOT_FOUND` sits beside `ALREADY_PROCESSED` in
  `SDK_RPC_CODES`.
- A 503 on the validity check before the first send says nothing about
  the blockhash, so the send goes ahead. If the blockhash had expired, the
  preflighted send answers `BLOCKHASH_NOT_FOUND`, which takes the same
  retry path.

Where it has to live: the rebuild needs the reviewed `BuiltRoute` (core,
`src/core/signTimeRoute.ts`), but the expiry is found inside the wallet
adapter's `sendSerializedTransaction` (`src/wallets/solana.ts`), which
`sendRouteTransaction` calls with only the transaction bytes. So the
adapter reports "expired before the first send" as a distinct internal
error, and the core send step catches it once, rebuilds, and sends again.
Both widget flows and `sendReviewedRoute` go through that step.

In the code: `broadcastUntilSettled` (`src/wallets/solanaBroadcast.ts`)
checks validity before the first send and throws
`SolanaExpiredBeforeSendError` (its message is the exact "expired before
inclusion" text) on an invalid answer or `BLOCKHASH_NOT_FOUND`.
`sendSignableRoute(reviewed, route, chainId?, options?)` catches it once,
reruns `routeForSigning(reviewed)`, calls `onRetry` with
`SIGNING_RETRY_MESSAGE`, and sends the rebuild. A second one propagates.
Deposit shows the message under the swipe (`CryptoPaySwipeSection`), swap
on its processing screen. `npm run check:host-types` typechecks the host example
in `scripts/host-types/` against the built typings.

**Host API (signed off 2026-10-16, exactly as proposed).**

```ts
// @trustware/sdk/core
type SendReviewedRouteOptions = SendRouteTransactionOptions & {
  /** Called once, after the route was rebuilt and before the wallet is
   *  asked to sign it again. Show `message` with the second prompt. */
  onRetry?: (retry: SigningRetry) => void;
};
type SigningRetry = {
  reason: "blockhash_expired_before_send" | "blockhash_not_found_on_send";
  message: string; // "That took a little long, so we refreshed the route. Please approve again."
  route: BuildRouteResult; // the rebuilt route about to be signed
};
sendReviewedRoute(reviewed, chainId?, options?: SendReviewedRouteOptions)
```

`SendReviewedRouteOptions` and `SigningRetry` are exported from
`@trustware/sdk/core` beside `BuiltRoute`; `ReviewedRouteSend` is
unchanged. The approval also covers the behaviour change: a host calling
`sendReviewedRoute` on a Solana route can get one extra wallet prompt when
signing took too long, whether or not it passes `onRetry`. Without
`onRetry` the second prompt just comes with no message.

The backend's 409 landed (quicklinks_v1 b43dbdeb):
`{"success":false,"error":{"code":"BLOCKHASH_NOT_FOUND","message":"Solana transaction's blockhash is no longer valid; rebuild and sign again","context":{"blockhash","error","signature"}}}`.
Across RPC endpoints the proxy answers with the strongest outcome:
success, then `ALREADY_PROCESSED`, then `BLOCKHASH_NOT_FOUND`, then 503
`BROADCAST_FAILED`.

### Solana: never lose the receipt for an accepted send

Ruling (2026-10-16): a Solana send the network accepted must always reach
the backend as a receipt.

Why: in real-wallet testing at 20:13–20:14 the automatic re-sign worked
(transaction `5YNN7Vym…uTtc` finalized, and Mayan bridged 1.612959 USDC to
Polygon). But the first `tx-status` read answered 503 `RPC_CALL_FAILED`
(the backend's public RPC timed out, then dRPC refused). The loop treated
that as fatal, so the widget showed an error and no receipt was posted.
The backend had no record of a transaction that landed until one was
posted by hand. Lost payment tracking must be impossible.

The rules:

1. The receipt is posted as soon as the first send is accepted (200, or
   409 `ALREADY_PROCESSED`), before any status polling, so the backend's
   poller tracks the transaction whatever the browser does next. Exactly
   one receipt per sent signature. A failed receipt post retries with a
   bounded backoff and logs loudly, and never stops the rebroadcast loop.
2. A `tx-status` 503 `RPC_CALL_FAILED` is transient, like
   `blockhash-valid`'s: the loop carries on. It still stops only on
   `success`, on `failed` with an `err`, or on an invalid blockhash
   followed by a final status read. If that final read can't be made
   (503), the result is neither "expired" nor a failure: the transaction
   was submitted and is still confirming. The send returns its signature,
   and the widget's processing screen tracks the intent through the
   backend (`trackIntent`, `src/core/intentTracking.ts`).

**Rule 1 signed off 2026-10-16 (Proposal A, exactly as recorded).**
Before it, nobody below the caller posted receipts: the widget's
`trackIntent`, hosts (the README told them to call `submitReceipt`) and
`runTopUp` each posted after `sendSerializedTransaction` returned, which
was after the loop settled. The approved design:

- `SolanaWalletInterface.sendSerializedTransaction(serializedTransactionBase64, chainId?, options?: { onAccepted?: (signature: string) => void })`:
  the SDK's own adapters call `onAccepted` once, right after the first
  send is accepted (200, or 409 `ALREADY_PROCESSED`). A host-built wallet
  that ignores it keeps today's behaviour: the receipt is posted when the
  call returns.
- `sendReviewedRoute` delivers the receipt itself, for EVM and Solana
  alike, through the same bounded-retry delivery `trackIntent` uses,
  started at `onAccepted` (or when the EVM hash comes back).
  `ReviewedRouteSend`'s `sent` keeps `receipt`, documented as already
  delivered. Hosts stop calling `submitReceipt` after `sendReviewedRoute`,
  and the README says so. A duplicate post carries the same
  `Idempotency-Key` (the signature).
- The widget starts `trackIntent` from `onAccepted`, in a mode that
  doesn't post the receipt a second time. `runTopUp` stops posting its
  own.
- `sendRouteTransaction` doesn't change: its callers keep posting.

The same sign-off closes the gaps the first version left. Once a send was
accepted, its receipt is already on its way, so:

- any later status or validity read failure (any code, or a fetch
  `TypeError`) ends the loop as "submitted, still confirming", never as
  an error;
- a transaction that lands with an `err` keeps its receipt, and the error
  is surfaced.

In the code:

- `deliverReceipt` (`src/core/intentTracking.ts`) is the one receipt
  poster: a bounded backoff (`TRACKING_TIMEOUT_MS`) that never rejects
  and logs every ending but "recorded" as an error. Its first POST is
  dispatched before it returns, which is what orders the receipt ahead of
  the first status read. `trackIntent` never posts; it only polls and
  reads how the delivery ended (`receiptDelivery` is required).
- `sendRouteTransactionReporting` (`src/core/tx.ts`, behind the unchanged
  `sendRouteTransaction`) starts `deliverReceipt` and calls `onAccepted`
  exactly once per send, with an `AcceptedTransaction` carrying the
  delivery: for EVM when the wallet returns the hash (the
  `eth_sendTransaction` and wagmi `sendTransaction` branches), for Solana
  when the SDK's adapter reports its first accepted send, or when a
  wallet that doesn't report it returns.
- `sendSignableRoute` hands that on as an `AcceptedSend`. Both widgets
  switch to their processing screen at that moment and run `trackIntent`
  with it. `runTopUp` waits for the delivery to be recorded before
  polling. The smart-account path commits through the same
  `deliverReceipt` (see "Commit handshake" below).
- In `broadcastUntilSettled`, `onAccepted` runs right after the first
  accepted send. After that, a fault (a read failing with any code, a
  fetch `TypeError`, an undocumented rebroadcast refusal, an unknown
  status) is `OutcomeUnknownError`, which ends as "submitted, still
  confirming" (logged), never as an error.

### Commit handshake (BVT-251)

The SDK half of quicklinks_v1
`docs/plans/2026-10-23-bvt-251-commit-handshake.md` (sections 1 to 4 and
6). Release this only after the backend handshake ships: the SDK refuses
a route without `expiresAt`, and the backend's first slice doesn't send
one yet.

- **Commit body** (`src/core/receipt.ts`). `ReceiptCommit` is a union:
  exactly one of `txHash` / `userOpHash`, and `userOpHash` always with
  `sponsorshipRequestId`. The `Idempotency-Key` is the hash.
  `commitReceipt` is the one poster; the public `submitReceipt` keeps its
  positional signature and commits a `txHash`.
- **Refusals branch on `code`, never `error`.** A refusal with a code
  throws `ReceiptCommitError` (an `HttpError`). `attemptReceipt`
  classifies it once for every retry loop: a 5xx, a network failure, a
  rate limit, or a code in `RETRYABLE_RECEIPT_CODES` is transient;
  `route_intent_not_found` is `intent_not_found`; every other code,
  including one newer than the SDK, is final and surfaces with its code.
  A codeless 401/403 (the API-key middleware) is final with `code: null`.
  Any other codeless refusal is a contract violation and crashes the
  delivery, logged.
- **Sponsored path** (`src/smart-account/send.ts`). The userOp hash is
  committed the moment the bundler accepts it
  (`commitAcceptedUserOperation`). The ≤45 s inclusion poll that follows
  only finds the bundle tx hash for the explorer link; it never throws,
  because a throw after acceptance makes both widgets resend the route
  from the EOA. The paymaster's `requestId` is required before the userOp
  is sent.
- **Replacements** (`src/core/evmReplacement.ts`). After an EVM send from
  an EIP-1193 wallet, `watchForReplacement` runs viem's
  `waitForTransactionReceipt` over the wallet's provider until the tx is
  mined or `TRACKING_TIMEOUT_MS`. A replacement (speed-up, cancel, any
  same-nonce tx) mined on the same chain is committed with
  `deliverReceipt`; the backend decides whether it is a proven
  replacement. A wagmi-adapter wallet exposes no provider, so its
  replacements aren't seen.
- **Expiry** (`src/core/routeExpiry.ts`). `buildRoute` and
  `buildDepositAddress` parse `expiresAt` strictly (Go's RFC 3339 output,
  calendar-checked) into `BuildRouteResult.expiresAt: Date`, and read the
  response's `Date` header (IMF-fixdate, round-trip checked; the backend
  exposes it over CORS) into `serverClockOffsetMs = Date.parse(Date) -
  Date.now()` at arrival. A missing or malformed value of either throws
  `ResponseShapeError`; the device clock is never used in place of
  `Date`. Expiry is judged on the latest the server's clock can read,
  `Date.now() + serverClockOffsetMs + 999 >= expiresAt` (`serverNowMs`,
  the one place the 999 ms lives): `Date` is truncated to the second, so
  the SDK refuses up to 1 s early rather than sending up to 1 s late. A
  skewed device clock neither expires a fresh route nor keeps a dead one
  alive.
  `sendRouteTransactionReporting` checks it at entry and again right
  before the EVM send, and `sendRouteAsUserOperation` at entry and before
  each bundler attempt: past it they throw `RouteExpiredError` and send
  nothing. Both widgets catch it
  and re-quote (deposit: `useRouteBuilder.refreshRoute`; swap: the same
  fetch its countdown makes), and their refresh timers count down to
  `quoteRefreshIntervalMs`: `routeRefreshMs`, cut short by the route's
  expiry. Deposit mode now schedules each refresh from the route's
  arrival instead of a fixed interval.
- **Status.** `"expired"` is terminal in `pollStatus` and `trackIntent`
  (outcome `expired`, shown like an untracked receipt). A status the SDK
  doesn't know keeps polling and says nothing about the receipt.
- **Solana.** Every `send-serialized` call names `routeIntentId`, so the
  backend commits the signature at broadcast; repeats are no-ops there.
  It travels through `SolanaWalletInterface.sendSerializedTransaction`'s
  `options.routeIntentId`.

### Sponsored user operations use the bundler's suggested fees (2026-12-04)

Every attempt of the send loop in `src/smart-account/send.ts` that doesn't
follow a fee rejection is priced by `fetchSuggestedUserOperationFees`
(`src/smart-account/fee-utils.ts`): `suggested.maxFeePerGas` and
`suggested.maxPriorityFeePerGas` from `rundler_getUserOperationGasPrice`,
used as they are.

Why: the code used to read `fast` / `standard` / `slow` from that answer.
Alchemy's answer has none of those keys, and its docs name only
`suggested`. So the read returned `undefined` every time, without a word,
and Account Kit's own estimate priced the operation. On Base that estimate
is the base fee plus 20% plus the priority fee, below the bundler's minimum
(base fee plus 27%, priority fee plus 25%, per Alchemy's bundler FAQ). On
staging on 2026-12-04 an operation at 7,000,000 / 1,000,000 wei was
accepted and sat unbundled. That the fee floor is why is inferred, not
read from a bundler record. `sendUserOperationFees.test.ts` sends one
operation through the same client with no fees given, on the same base
fee, and reads those exact fees off it.

- **No multiplier.** Rundler builds `suggested` from the base fee it
  requires plus 50% and the priority fee it requires plus 30%
  (rundler `docs/architecture/rpc.md`; the captured Base answer matches:
  5,000,000 x 1.27 x 1.5 + 1,000,000 x 1.3 = 10,825,000). The old `* 2n`
  was never applied, because its branch never matched.
- **The answer is parsed strictly.** Anything but an object with a
  `suggested` object holding two JSON-RPC hex quantities throws
  `ResponseShapeError` with source `rundler_getUserOperationGasPrice`.
- **A failed call fails the send, with nothing sent.** This was chosen in
  the fix and reported for review; it is not a user ruling. There is no
  price to fall back to: Account Kit's estimate is the one known to
  underprice. Transient failures are already retried below this call, by
  viem's transport (3 retries) and `withRateLimitRetry`. Both widgets
  already handle a sponsored send that throws before the bundler accepted
  anything: swap mode sends from the wallet instead, and deposit mode
  shows the error and uses the wallet on the next try.
- The retry path is unchanged: 112% of the bundler-reported fees on
  `-32602 replacement underpriced`, 101% on `-32000 precheck failed`.
- Not verified: that Alchemy answers this method on every chain the
  sponsored path runs on. A chain where it doesn't now fails the sponsored
  send, naming the method, instead of sending underpriced.

### Burner-wallet findings (2026-12-04)

Real-wallet runs of every route type on mainnet (a burner wallet driving
the local widget) found these. The user ruled "just fix them".

- **Swap mode's pickers list every chain, whatever wallet is connected**
  (user ruling 2026-12-04: "the user can enter an evm receive address in
  the ui, dont hide chains"). A first fix that limited the sell picker to
  the connected wallet's chain family was reverted.
- **A wallet app with an account on both chain families uses both** (user
  ruling 2026-12-04: "it could just use the sol addr of ur wallet
  automatically", then the choice "Also use Phantom's EVM account").
  Phantom is two entries in `WALLETS`, `phantom-solana` and `phantom-evm`,
  and the widget still holds one connected wallet. `src/wallets/companion.ts`
  pairs the two. MetaMask is paired the same way, `metamask` with
  `metamask-solana` (user ruling 2026-12-04: "do the same thing for
  metamask solana mode"). In swap mode the sell token's chain decides which account
  is the connected wallet: with Phantom (Solana) connected, picking a sell
  token on an EVM chain connects Phantom (EVM) in its place
  (`switchToCompanion`), so the sender, the balances and the
  signer are all the EVM account. A refused switch leaves the first wallet
  connected and the CTA reads "Connect Phantom (EVM)". When the buy chain
  is the other family, the receive-address field is filled with the other
  account's address (`companionAddress`); the user can still
  change it. A wallet with no pair (Solflare, Rabby) behaves as before:
  the receive field is empty, and an unsendable sell token gets the API's
  `invalid_address` verdict. Deposit mode does not switch accounts yet.
  Verified on mainnet 2026-12-04: Phantom (Solana) connected, Base ETH
  sold for SOL from the EVM account (`0xf61d207f…b31c`), SOL delivered to
  the filled Solana address. And for MetaMask: MetaMask connected, SOL
  sold for Base USDC from the Solana account (`5Dm9NLWz…3XVq`), USDC
  delivered to the filled EVM address. MetaMask's Solana account is a
  Wallet Standard wallet, wrapped by `walletStandardToSolanaProvider`
  (`src/wallets/solana.ts`), so its signing path is not Phantom's.
  **None of this is public API** (user ruling 2026-12-04: "make the
  companion stuf internally"). `switchToCompanion`, `companionAddress` and
  their result types live in `src/wallets/companion.ts`, which no barrel
  re-exports, and `walletManager` gains no member. The switch needs the
  manager's private state, so `manager.ts` exports
  `replaceConnectedExtensionWallet` for it, and the wallets barrel names
  what it re-exports from `./manager` instead of `export *`, which is what
  keeps that function out of `@trustware/sdk/wallet`.
  `scripts/host-types/wallet-entry.ts` fails the build if a host can reach
  any of them.
- **A streamed balance load keeps the selected token until every chain has
  answered.** Balances arrive chain by chain. `applyWalletTokenState` used
  to judge the selected token against each partial result, so a token on a
  chain that had not answered yet was replaced by the largest holding so
  far, and the next chunk could then restore the token without its chain
  (Base ETH shown on Polygon with POL's balance). It now replaces a token
  the wallet doesn't hold only on the `complete` load. The account switch
  above hits this on every switch, since a token is always selected then.
- **The API judges a route's addresses, not `buildRoute`** (user ruling
  2026-12-04: "the sdk should not check"). Case 08 (Phantom connected,
  ETH on Base to SOL) sent the Solana address as `fromAddress`.
  `buildRoute` ran `validateRouteAddresses` before any request (added in
  63f9a8d, 2026-03-20) and threw "From address: EVM addresses must be
  0x-prefixed 20-byte hex strings.", which mapError showed as "An
  unexpected error occurred". The API refuses the same request with a 400
  `invalid_address` and one `rejected` outcome per provider, so the
  pre-check is gone and that verdict is the one shown.
  `validateRouteAddresses` stays exported for hosts. `buildRoute` checks
  no address at all.
- **The SDK validates no Bitcoin addresses** (user ruling 2026-12-04: "we
  dont validate btc addresses, so remove btc related code").
  `validateBtcAddress`, the BTC deposit refund-address rule (in
  `buildRoute` and `validateRouteAddresses`) and the swap receive field's
  Bitcoin pattern are deleted. A Bitcoin chain gets the verdict of any
  chain type the SDK has no validator for: `validateAddressForChain`
  answers "Unsupported or unknown chain type." `refundAddress` is still
  sent to the API as given. `validateBtcAddress` was exported from the
  package root and `validateRouteAddresses` took a `refundAddress`, so
  both removals are breaking changes. The widget already hid Bitcoin
  chains (`useChains`); the rest of the Bitcoin code (the WalletConnect
  network, the hidden wallet tab, the chain-type alias) is not address
  validation and stays.
- **The error names the address the API refused.** The outcome's message
  is `provider "<name>" rejected fromAddress: ...` or `... rejected
  toAddress: ...` (quicklinks_v1 `engine/capabilities.go`,
  `validateAddressField`), the only place the field is named.
  `parseRouteError` reads it into `rejectedField`, as it already reads a
  minimum out of a provider message. mapError says the connected wallet
  can't send from that network for `fromAddress`, the recipient is invalid
  for `toAddress`, and names neither when no message says which. A wallet
  that can't send from the sell chain is still pickable; that product gap
  is open.
- **Tracking waits longer once the backend holds the transaction.** A
  Polygon to Base deposit finished in about 7.5 min, but the widget showed
  "Request Timed Out" at 5 min while the backend reported `bridging`.
  `TRACKING_TIMEOUT_MS` (5 min) still bounds tracking while the backend
  has no record of the send. Once the backend holds it (the receipt was
  recorded, or a status read shows `submitted` or `bridging`), tracking
  runs to `RECORDED_TRACKING_TIMEOUT_MS` (60 min) from the start. 60 min covers slow bridges (Ethereum finality,
  canonical L2 bridges) with room to spare, and still ends.
- **Solana send failures say what happened.** The send loop's three
  failures ("was not sent", "failed on chain", "expired before
  inclusion") fell through mapError to "Something Went Wrong", and
  deposit's `mapTransactionError` read "on chain" as a wrong network.
  `parseSolanaSendFailure` (`src/wallets/solanaBroadcast.ts`) is the one
  reader of those messages; mapError maps them before its substring rules
  (a base58 signature can spell "rpc"), and both pre-mappers pass them
  through whole. A preflight refusal for `insufficient lamports` reads
  "Not Enough SOL".
- **The token in config examples is an address.** `toToken: "USDC"` as a
  symbol got "No Route Found" on 2026-12-04; the address routed. The
  examples below also pass `apiKey` inside `config`, the only place
  `TrustwareProvider` reads it.

### Other Subsystems

- `src/modes/swap/` — swap mode, selected with top-level `mode: "swap"` (the older `features.swapMode: true` is deprecated but still honored as equivalent): `SwapMode.tsx`, `currency.ts`, hooks (`useSwapRoute`, `useSwapExecution`, `useForex`), components.
  - Picking the token the other side already holds flips the two sides, the same as the flip button (`sides.ts`). A flip is refused when it would put a token on the buy side the host forbids (`swapLockDestToken`, or a token outside `swapAllowedDestTokens`). In that case the flip button is disabled and the sell picker hides the buy token.
  - Both sides hold the same token only during a vault deposit: selling a vault's own asset into it is a real route (BVT-398's "move to a better vault"), so with a vault selected that pick just sets the sell token. Automatic picks (the wallet's largest balance on connect, the host's default buy token) never put one token on both sides outside a vault deposit; they leave the sell side empty instead.
- `src/smart-account/` — ERC-4337 path: `createTrustwareSmartAccountClient`, `sendRouteAsUserOperation`, `permit2.ts` (`PERMIT2`, `randomPermit2Nonce`), `uniswap.ts`, `fee-utils.ts`.
- `src/identity/` — multi-chain wallet identity resolution (address ↔ chain normalization, used by `Trustware.getIdentity()`/`resolveAddressForChain`).
- `src/wallets/` — detection + connection (`detect.ts`, `connect.ts`, `manager.ts` (`walletManager`), `adapters.ts`, `bridges.ts` (wagmi bridge), `eipWallets.ts`, `solana.ts`, `deepLink.ts`, `metadata.ts`). `eipWallets.ts` exports `useEIP1193` and `useWagmi` — plain adapter factories, **not** React hooks, despite the `use` prefix. **Do not rename them**: the names are the published API (docs.trustware.io and host integrations import them by name). The prefix means `react-hooks/rules-of-hooks` flags host call sites inside `useMemo`/`useEffect`; hosts silence it with an eslint-disable comment.
- `src/config/` — `store.ts` (`TrustwareConfigStore`), `defaults.ts`, `merge.ts`, `walletconnect.ts`.
- `src/errors/` — `TrustwareError.ts` + `errorCodes.ts` (`INVALID_CONFIG`, `INVALID_API_KEY`, `WALLET_NOT_CONNECTED`, `BRIDGE_FAILED`, `NETWORK_ERROR`, `INPUT_ERROR`, `UNKNOWN_ERROR`).
- `src/events/events.ts` — `TrustwareEvent` union (`error`, `transaction_started`, `transaction_success`, `wallet_connected`, `token_page_loaded/error`, `balance_stream_chunk/fallback`, `swap_route_changed`), surfaced via `config.onEvent`.
- `src/validation/address.ts` — `validateAddressForChain`, `validateRouteAddresses`.
- `src/utils/chains.ts` — chain key/type normalization and native-asset address identity. `src/logos/` — bundled logo asset.

### Native asset addresses

Native SOL is the Solana System Program id, `11111111111111111111111111111111`
(`NATIVE_SOLANA`). The same id names the native asset of every Solana-VM
chain, Eclipse's ETH included. EVM chains use the sentinel
`0xeeee…eeee` (`NATIVE_EVM`).

- `src/utils/chains.ts` is the only module that defines these. Compare token
  addresses with its `normalizeAddress`, key a token with `tokenIdentityKey`,
  and ask "is this the native asset?" with `isNativeTokenAddress`. Don't add
  a second copy anywhere, and don't compare token addresses with a bare
  `toLowerCase()`: Base58 mints are case-sensitive. To find the catalog
  record for an address, use `Registry.lookupToken`.
- The token catalog lists native SOL twice: once at the System Program id
  (Relay) and once at the EVM sentinel (Squid, the record with the logo and
  price). The registry rewrites the sentinel to `NATIVE_SOLANA` as it loads
  the catalog, so everything past the registry sees one spelling.
- On the routing wire (`buildRoute`, `buildDepositAddress`),
  `canonicalRouteToken` sends native SOL as the EVM sentinel. That's the
  routing API's native-asset convention for every chain. Relay, LiFi and
  Khalani quote identically with either spelling (checked against a local
  backend on 2026-10-14, SOL to and from Base and SOL to USDC on Solana).
  Squid is the exception: its adapter translates only the sentinel and would
  pass the System Program id through as a mint. Squid's Solana support was
  under maintenance then, so the sentinel stays until that is verified.
- `So11111111111111111111111111111111111111111` is not an address. The SDK
  once invented it as a native-SOL placeholder and nothing external emits
  it, so don't bring it back. `So1111…112` is wrapped SOL, a separate SPL
  token.

### Wallet balances

The token picker's "Your tokens" rows come from one wallet-balance load
(`useWalletTokenState`). A failed load, or a chain the backend reports an
error for, is shown in the picker ("Couldn't load your Solana balances:
<reason>") and never swallowed: an empty "Your tokens" must mean the wallet
holds nothing listed, not that loading broke. Picking a catalog token keeps
working when a balance is unknown; the token's balance shows as unavailable,
never as 0. `knownTokenBalance` returns null for it, so the amount screen
skips the balance check and hides the slider instead of refusing every
amount as over a balance of 0. Swap mode reads balances from the loaded
wallet rows (`findWalletBalanceRow`) and does not fetch per pick.

The rows are ordered by USD value, then unpriced tokens by amount
(`sortWalletTokensByValue`). Raw balances can't be compared across tokens
with different decimals, so don't sort by them. Both picker lists show 50
rows before "Show all" (`visibleTokenRows`). A large wallet lists hundreds
of supported tokens on one chain.

### WalletConnect Integration

WalletConnect uses `@reown/appkit-universal-connector` (`@reown/appkit*` ^1.8.x), configured in `src/config/walletconnect.ts` (defines the Solana CAIP network + Universal Connector). A built-in project ID ships in `src/constants`; override via `config.walletConnect.projectId`.

## Build Configuration

- **Bundler**: tsup (esbuild-based)
- **Output**: ESM + CJS + TypeScript declarations
- **External deps**: react, react-dom, wagmi, @rainbow-me/rainbowkit, @walletconnect/ethereum-provider, qrcode, radix-ui (viem stays external too — peer dep)
- **One build, split into chunks (BVT-494).** Every entry is in one tsup
  config with `splitting: true`, for ESM and CJS alike, so a module two
  entries use lives in one shared chunk and exists once at runtime. Before,
  each entry carried its own copy: an error thrown by `./smart-account` or
  `./core` failed `instanceof` against the class exported from the root, and
  `Trustware.init` from the root left `./core`'s config store empty. Don't
  add a second tsup config or turn splitting off. `npm run test:dist` checks
  the built output, and CI runs it.
- **Never import the root barrel (`src`, `src/index`) from inside `src/`.**
  The root is an entry and reaches the whole widget, so one such import in
  `src/config/merge.ts` put the widget in every entry's chunk graph
  (`./smart-account` measured 647 kB against a 65 kB budget). ESLint refuses
  it. Import from the defining module.
- What splitting does not cover: a process that loads the ESM build and the
  CJS build of the SDK side by side (the dual-package hazard) still holds two
  copies of everything.

## Code Style

- ESLint 9.x flat config
- Prettier (2-space indent, 80 char width, semicolons)
- Module resolution: `baseUrl: "."` (no `paths` configured). Imports use `src/...` (baseUrl-relative) or relative paths. **No `@/` alias** — do not introduce it without also wiring `tsconfig` `paths` and the tsup/build resolver.

### Import Conventions

Each directory has a barrel `index.ts` that re-exports all public symbols. **Always import from the barrel**, not individual files:

```typescript
// Good - import from barrel
import { AmountSlider, TokenSwipePill, LoadingSkeleton } from "../components";
import { useRouteBuilder, useTransactionSubmit } from "../hooks";
import { colors, spacing, fontSize } from "../styles";

// Bad - import from individual files
import { AmountSlider } from "../components/AmountSlider";
import { useRouteBuilder } from "../hooks/useRouteBuilder";
import { colors } from "../styles/tokens";
```

When adding a new component/hook/module, export it from the directory's `index.ts` barrel file.

## Styling Architecture (CRITICAL)

**DO NOT use Tailwind CSS, external CSS files, or any CSS-in-JS library for widget styling.**

The widget uses **inline styles only** to ensure it works when embedded in any host application (Next.js, Vite, etc.) without requiring the host to process CSS.

### Style System Structure

```
src/widget/styles/
  index.ts           # Barrel export
  tokens.ts          # Design tokens (colors, spacing, typography, shadows)
  theme.ts           # CSS variable injection via <style> tag
  animations.ts      # Keyframe definitions for injection
  utils.ts           # mergeStyles() utility for conditional styles
```

### Patterns

**Static styles** - Define as `React.CSSProperties` constants:

```typescript
const buttonStyle: React.CSSProperties = {
  padding: spacing[3],
  backgroundColor: colors.primary,
  borderRadius: borderRadius.xl,
};
```

**Conditional styles** - Use `mergeStyles()`:

```typescript
<div style={mergeStyles(
  baseStyle,
  isActive && activeStyle,
  isDisabled && { opacity: 0.5 }
)}>
```

**Animations** - Keyframes are injected via `<style>` tag in WidgetContainer:

```typescript
<div style={{ animation: 'tw-fade-in 0.3s ease-out' }}>
```

**Theming** - CSS variables injected via `<style>` tag, referenced in inline styles:

```typescript
backgroundColor: "hsl(var(--tw-background))";
```

### Why No Tailwind/External CSS

When the SDK is embedded in a host app, the host's build system doesn't process the SDK's CSS:

- Tailwind classes won't be compiled
- CSS imports may fail or be ignored
- PostCSS plugins won't run

Inline styles are self-contained and work everywhere.

## SDK Usage in Consumer Apps

### Basic Setup (React/Vite/Next.js)

1. **Install the SDK**:

```bash
npm install @trustware/sdk
```

2. **Wrap your app with TrustwareProvider**:

```tsx
import { TrustwareProvider } from "@trustware/sdk";

function App() {
  return (
    <TrustwareProvider
      config={{
        apiKey: "your-api-key",
        routes: {
          toChain: 8453, // Base chain ID
          toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // USDC on Base
          toAddress: "0x...", // Destination wallet
        },
      }}
    >
      <YourApp />
    </TrustwareProvider>
  );
}
```

3. **Add the widget anywhere in your app**:

```tsx
import { TrustwareWidget } from "@trustware/sdk";

function TopUpPage() {
  return (
    <div>
      <h1>Top Up Your Wallet</h1>
      <TrustwareWidget />
    </div>
  );
}
```

### With Wagmi/RainbowKit (Recommended)

For apps using wagmi and RainbowKit, wrap TrustwareProvider inside the wagmi providers:

```tsx
import { WagmiProvider } from "wagmi";
import { QueryClientProvider } from "@tanstack/react-query";
import { RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { TrustwareProvider, TrustwareWidget } from "@trustware/sdk";

function Providers({ children }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider>
          <TrustwareProvider
            config={{
              apiKey: process.env.NEXT_PUBLIC_TRUSTWARE_API_KEY!,
              routes: {
                toChain: 8453,
                toToken: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", // USDC on Base
                toAddress: "0x...",
              },
            }}
          >
            {children}
          </TrustwareProvider>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
```

### Widget Flow

The widget follows this user flow:

1. **Home** - User sees deposit options (Pay with crypto / Pay with fiat)
2. **Select Token** - Two-column layout to select chain and token
3. **Confirm Deposit** - Amount entry with slider, token carousel, fee summary
4. **Swipe to Confirm** - Final confirmation before transaction
5. **Processing** - Transaction submitted and waiting for confirmation
6. **Success/Error** - Result screen

### Key Components

| Component              | Description                                       |
| ---------------------- | ------------------------------------------------- |
| `TrustwareProvider`    | Required context provider with API key and config |
| `TrustwareWidget`      | Full deposit widget with all UI states            |
| `TokenSwipePill`       | Horizontal token carousel with swipe gestures     |
| `AmountSlider`         | Range slider with snap-to-tick behavior           |
| `SwipeToConfirmTokens` | Swipe gesture for secure confirmation             |

## Changelog

Per-release history is auto-generated by git-cliff in `CHANGELOG.md` (see Release Process). Do not hand-maintain a changelog here.

Known drift: git-cliff commits `CHANGELOG.md` during a **production** release, so the update lands on `main` and nothing merges it back. `staging`'s copy therefore falls behind by every prod cut until someone syncs it (`git show origin/main:CHANGELOG.md > CHANGELOG.md`). A release whose section is missing entirely can be regenerated with `git-cliff vPREV..vTAG --tag vTAG`.

## Documentation

Public docs — API reference, integration guides, examples — live at
[docs.trustware.io](https://docs.trustware.io). **This repo has no `docs/`
folder; do not re-create one.** It previously held `coreGuide.md`,
`integrationGuide.md`, and widget refactor notes, all of which drifted into
documenting methods that never existed (`Trustware.getQuote`, `Trustware.on`, a
`theme` palette object). In-repo prose is limited to:

- `README.md` — install + quick start, and the only place SDK usage examples live
- `CLAUDE.md` — this file, for agents and contributors
- `LINTING.md` — lint/format tooling setup
- `THIRD_PARTY_NOTICES.md` — license attribution for bundled code; the only doc shipped in the npm tarball (`files[]`)

When changing a public API, update `README.md` **and** docs.trustware.io. Verify any example you write by compiling it — the deleted guides all type-checked as errors.

# Claude Code Instructions

## Working Style

- Push back on genuinely bad ideas, with reasoning. Point out bugs, misleading names,
  and better approaches when you see them. Direct but collaborative.
- If requirements are ambiguous or a design decision could reasonably go multiple ways,
  ask rather than guess. A quick question is cheaper than reworking a wrong assumption.
- **If a prompt looks damaged or wrong, STOP and say so** — truncated mid-sentence,
  duplicated blocks, garbled copy/paste, references to context that doesn't exist, or
  instructions that contradict prior decisions without acknowledging they do. Do not
  execute a best-guess reconstruction. A mangled prompt executed faithfully is worse
  than a delay.
- **Decisions live in the repo, not in chat.** When a ruling or plan change arrives
  mid-session, write it into the durable work file (progress notes, this file, the
  relevant spec) and commit before executing it. If the session ended the moment
  after the message was read, the repo alone must be enough to act on it.

## No Silent Failures

Crashes make bugs obvious and fixable. Silent fallbacks make bugs hard to find.
Fail loudly when something goes wrong — never hide bugs behind default values or
fallback behavior.

- If a condition indicates a programmer error, crash (throw/panic/assert). Do NOT
  silently fall back to a default. `port = config.port ?? 8080` hides missing config;
  assert it exists instead.
- Do not type values as optional/nullable when they are always expected to be present.
  Use direct access and let violations crash — that's a bug to fix, not a case to handle.
- Do not add defensive code for "impossible" cases. If a branch should be unreachable,
  fail with an error saying so — never a silent default. Use exhaustiveness checking
  in switches/matches over closed sets so adding a variant breaks the build, not the
  runtime.
- Do not catch errors that indicate bugs. If parsing internal data or indexing a
  structure you just built can fail, that's a bug — let it crash. Empty catch blocks
  are forbidden.
- Every raised error includes what went wrong and the offending values:
  `Unknown effect type "reverb2" in project "demo"`, not `invalid input`.
- Validation happens at IO boundaries (file load, network, IPC, user input) with strict
  schemas — reject bad data with specifics, never repair it. Past the boundary, data is
  trusted and invariants are asserted, not handled.
- Environmental failures (disk full, permission denied) are hard errors surfaced to
  the user, naming the operation and the OS error. Never continue in a silently
  degraded mode. Report the error you observed; don't speculate about causes you
  didn't measure.
- Shell scripts use `set -euo pipefail`.
- Gate-then-commit chains must be failure-aborting: `check && commit`, never
  `check; commit` — a red gate must make the commit unreachable, not optional.

## Types Guarantee Correct Use

**A type's signature must guarantee that it can only be used correctly.** Making
invalid states unrepresentable is the best-known instance, but the principle is
broader: design every API so the misuse you would otherwise document, review for,
or debug is instead a compile error or unwritable. If correct use depends on a
calling convention the signature doesn't force, redesign the signature. (In
dynamically-typed languages, apply the same principle via validating constructors,
runtime schemas, and lint rules — the enforcement mechanism changes, not the goal.)

- Constrained values get their own types with validating constructors — a normalized
  0…1 parameter, an ID, a hash. Construction is the only way in, and construction
  fails loudly on violation. Raw numbers/strings are for values with no invariant.
- Parse, don't validate: unvalidated input crosses the boundary exactly once, becoming
  rich domain types. Downstream functions accept only those types, so "forgot to
  validate" cannot be written.
- Put units in types (`seconds`, `ticks`, `pixels`, `cents`). A unit mixup must fail
  to typecheck. Names alone are NOT enough for domain quantities — use nominal/branded
  types or wrapper structs with unit conversions as the only constructors. Distinguish
  quantities that look alike but make different claims (integer grid positions vs.
  continuous positions).
- State that must change together lives behind one object whose methods preserve the
  invariant; no naked setters that can desynchronize sibling fields.
- An operation that can legitimately refuse returns a result the caller must
  explicitly handle — never a boolean the caller can ignore. (Bugs still crash.)
- Detect "did X happen" by reading a direct fact — a monotonic counter, an identity —
  never a proxy (stack depth, array length, a timestamp) that can alias under
  saturation or reuse.
- Resource lifetimes: when a lifetime is lexical, expose only a bracket construct
  (acquire, run, release in finally/defer/RAII) so leaking is unwritable. When a
  lifetime spans events, acquisition goes only through a shared lifecycle primitive
  whose signature demands everything abnormal-end handling needs; release on every
  exit path is that primitive's tested contract, not each call site's memory.
- Cross-cutting policies (write gating, locking, validation, sanitization) are
  enforced at ONE structural chokepoint that all call sites flow through, with
  tooling making bypass a build failure — never by remembering to add a guard at
  each site. Per-site discipline produces endless hole-patching; a chokepoint makes
  the next hole impossible to write.

## Testing

Write tests for all new functionality. Tests must rigorously verify intended
behavior — vague assertions are worse than no test because they give false confidence.

Tests ship **in the same commit** as the code they cover — a feature without tests is
incomplete work, not a follow-up task.

- Assert exact expected values, not loose predicates like "contains 'error'".
- **Cover every legitimate use case.** Enumerate the distinct ways a real caller
  exercises the feature — the happy paths, plural — and test each explicitly. One
  happy-path test plus ten edge cases is under-tested where it matters most.
- Test the actual contract: exact outputs, exact error messages, boundary conditions,
  failure modes — alongside, never instead of, the legitimate-use enumeration. Aim
  for branch coverage.
- **Every claimed invariant is a property test.** Any "never"/"always" in a comment,
  commit message, or issue resolution must exist as a test spanning the full input
  regime — including regime boundaries and crossings, which is exactly where
  hand-picked small-perturbation examples pass while the claim is false. Use
  property-based generation for numeric or structural domains: examples prove
  existence; properties prove claims. Finiteness (no NaN/Inf) is part of every
  numeric claim.
- If a function should fail on bad input, test that it fails with the expected message.
- **A comparison test proves nothing unless its output is SENSITIVE to the behavior
  under test.** Saturated values, all-zero outputs, and round-trips through lossy
  identity all pass for broken code. After building a fixture or golden reference,
  inspect what it actually produces and verify a plausible bug would move the
  result — sensitivity is checked empirically, never assumed.
- **Attribution is measured, never inferred.** After each fix, re-run and record what
  actually changed. "These failures share my hypothesized cause" is an experiment to
  run, not a deduction to make.
- **When refactoring, implement the change first — against the spec or reference
  behavior — and only then run the tests as independent checks on finished work.**
  Never let a refactor emerge from fixing failing tests one by one: with "make this
  test green" as the goal, every edit bends toward whatever the code currently does,
  and drift flows through the sanctioned channel — setup changes — so the suite ends
  up green while certifying bugs. Tests steered by the work they check are not checks.
- Never make a test pass by weakening its assertions. Test failures are information:
  discuss with the user before changing either the test or the code.
- Run tests yourself when possible, but every run must be bounded and exit — no
  orphaned watch modes, dev servers, or background processes. Ask the user to run
  anything that requires infrastructure you shouldn't start.
- Verify UI or visual work by actually looking at output (screenshots, rendered
  results), not by assuming.

## Security

Write code to high-assurance standards. Code involving cryptography, authentication,
parsing untrusted input, crossing process/FFI boundaries, spawning processes,
filesystem access, or concurrency requires extra care and scrutiny.

- Prefer secure-by-default designs over manual discipline at every call site:
  templating that escapes by default, parameterized queries, schema validation on
  arrival at every trust boundary, centralized path resolution and checking.
- Never build shell strings, HTML, or queries from data. Spawn processes with
  argument arrays; render text as text.
- Executable content and data content are different things. If a format is supposed
  to be data, it must never gain an eval path, dynamic import, or plugin hook for
  user-supplied code — that boundary is what makes untrusted content safe, and
  breaking it is never acceptable.
- For cryptography: do not implement primitives or protocols — use established,
  audited libraries. Assume side channels exist: constant-time comparisons for
  anything secret-dependent, and never expose key material in errors, logs, or
  debug output.
- Adding a dependency means trusting its authors with arbitrary code execution —
  supply-chain risk is real. Only use well-known, actively-maintained packages; for
  anything less established, ask the user first.
- Think adversarially about your own designs and code. After each commit, review the
  diff for security issues relevant to the changed code (injection, path traversal,
  XSS, unvalidated input at boundaries, auth gaps, hardcoded secrets) and report
  findings before continuing.

## Formats and Interfaces

**Anti-Postel: be strict in what you accept AND strict in what you emit.** The
robustness principle is how format ambiguity, parser divergence, and security bugs
are born. Accept exactly what the spec defines and reject everything else with
specifics; emit exactly one canonical encoding, never "whatever happens to parse."
Leniency in a parser is not kindness — it silently becomes part of the format,
because whatever you accept, someone will ship.

- Reject, don't repair: malformed input is an error naming what's wrong, never a
  best-effort fix-up. There is no "probably meant" branch.
- No undocumented acceptance: if the parser takes it, the spec says so. If the spec
  doesn't say so, the parser rejects it.
- Canonical output: one valid encoding per document. If the format promises
  canonicality, test that re-encoding is byte-identical.

**Compatibility is a promise you make explicitly, not a default you drift into.**
Decide per project which surfaces carry a compatibility promise (shipped file
formats, wire protocols, public APIs) and which are internal and freely changeable.
For internal surfaces, the delete-don't-deprecate rule applies: change them and
update every consumer in the same commit. For surfaces that DO carry a promise:

- Breaking changes happen only behind an explicit version bump, and are always
  announced, never incidental: named in the commit message and called out when
  reporting the work.
- **Changes to promised surfaces stop for user sign-off.** Present the exact
  proposed change (signature, field, semantics) and wait for approval before it
  lands. No proceed-and-inform-later.
- Keep a fixture corpus: real artifacts from every supported version live in the
  repo, and each must load (and round-trip byte-identically where promised) as a
  permanent test. A fixture is never deleted or regenerated to make a test pass
  while its version is still supported.
- Round-trip property: `decode(encode(x)) ≡ x` over generated valid inputs, not just
  hand-picked examples.
- Every constant the format commits you to lives in one module under a snapshot
  test — changing one without a version bump in the same commit is a test failure,
  never a quiet edit.
- Specs ship test vectors: a clean-room re-implementer must be able to verify their
  implementation without reading your code.
- Determinism is tested, not assumed: same inputs ⇒ bit-identical outputs, proven by
  differential tests; no wall-clock reads or unseeded randomness in deterministic paths.
- Crash consistency: persistence writes are atomic (temp + rename, stated fsync
  policy); every reader has torn/truncated/garbage fixtures proving corruption becomes
  a boundary rejection — never a crash, never a silent repair.

## Editing Code — Never by Pattern

**Mass edits are never done with a regex, and the context of any edited code must be
understood before it is edited.** Edit site by site: read each one, know what it
means, change it deliberately. Pattern *searching* to find candidate sites is fine —
the ban is on pattern-driven *writing*. A regex matches a shape; what matters is the
meaning, and identical text can mean different things in different domains. Only
reading the call site tells them apart.

## Maintainability — Anti-Entropy Rules

A codebase built fast rots in predictable ways. These rules stop each one.

**One way to do each thing.**
- Before writing any function, component, or pattern, search for an existing one that
  does the job. Extend or reuse it; never write a parallel implementation.
- Finding two near-duplicates makes unifying them part of the current task, not a
  someday-cleanup.
- One canonical name per domain concept, everywhere. Never introduce a synonym for an
  existing concept; a new concept gets a named type in the core layer first.
- Constants and magic values have one home. Repeating a literal is a bug waiting to
  desynchronize.
- The same goes for every shared surface, not just literals: option lists, validation
  bounds, schemas, vocabularies. Define once; every consumer imports or composes it.
  A second dialog, boundary, or validator must never restate its own copy — even a
  copy that looks locally complete will silently drift.

**Delete, don't deprecate.**
- When a project has no external consumers of an interface, changing it means
  updating every call site in the same commit — no compatibility shims, re-export
  layers, or deprecation markers.
- Replaced code is removed in the commit that replaces it. No commented-out blocks,
  no unused exports, no `-old`/`-v2` files. Version control history is the archive.

**No premature abstraction.**
- Write the concrete version first. Extract an abstraction only when the second real
  use exists — not when you predict one. Interfaces with one implementation,
  factories, managers, and generic parameters "for flexibility" are slop.
- No configuration options, feature flags, or fallback paths nothing uses. Every
  branch must be reachable by a real requirement.

**Type honesty.**
- Escape hatches that silence the type system (`any`, unchecked casts, non-null
  assertions, `unsafe`) are forbidden or require a comment stating why they're safe.
  Prefer type guards and schema-validated parsing at boundaries. Silencing the
  checker is hiding a bug.

**Comments.**
- Comments state invariants, constraints, and non-obvious *why* — never *what* the
  next line does, never narration, never history (that's the commit message). Most
  code should need no comments because the names carry the meaning.

**Files and structure.**
- When a file grows past a few hundred lines, look for the module boundary trying to
  get out — but don't shatter code into fragments either; a file holds one coherent
  concern.
- Respect the project's dependency direction (e.g. UI depends on core, never the
  reverse; core stays free of platform concerns).
- Import from the defining module; avoid barrel/re-export layers that hide structure
  and breed cycles.
- No ad-hoc documentation litter: durable docs live in the designated docs location,
  working state in the designated progress file. No scratch SUMMARY/NOTES/PLAN files.

**Consistency beats local taste.**
- Before writing in any area, read the neighboring code and match its patterns. If a
  pattern deserves changing, change it everywhere in a dedicated refactor commit —
  never fork a second style alongside the first.

**Gardening is part of every milestone.**
- A milestone isn't done until: no dead code, no known duplicated logic, no lint
  suppressions without justification, sane file sizes, dependency rules passing.
  Entropy is removed on the spot, not logged for later.

## Style

- **Naming**: clear, descriptive names that read as plain English —
  `remainingAttempts` over `rem`, `decodeStemFile()` over `procF()`. Abbreviations
  only when universally understood (`id`, `url`, `config`).
- **Functional style**: prefer map/filter/reduce or iterator chains over manual loops
  with mutable accumulators when they make intent clearer. Don't force it when a loop
  reads better (hot paths often should be plain loops with no per-iteration
  allocation).
- **No incomplete code**: no TODO stubs or placeholder implementations. Every piece
  of code ships complete and functional. If a task is too large, discuss scope
  reduction rather than writing skeleton code.

## Commits

Make clear, atomic commits for every logical unit of work. Don't batch unrelated
changes.

- Start the message with a verb: Add, Fix, Update, Remove, Refactor.
- Be concise but specific: `Add onset envelope to modulation sources`, not
  `Update code`.
- Commit before moving on to the next task.
- Never stage blindly: no `git add -A` / `git add .`. Stage explicit paths for
  exactly the files the commit is about, and read `git status` before committing.
  The user's working files must never enter commits, gitignored or not.

## Issue and Task Management

- Never mark an issue or task completed without explicit user verification. Resolve
  individual points, but closure requires the user's confirmation.
- Always test changes before claiming they work; describe expected behavior and ask
  the user to verify.
