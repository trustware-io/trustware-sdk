# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.1] - 2026-12-24


### Fixed

- Treat route sponsorship as preliminary eligibility (BVT-446)


### Internal

- Refresh the SDK README and simplify the quick start
- Refresh SDK banner, quick start and integration guides
- Preserve receipt and document nonterminal status in headless example
- Save deposit receipts before polling and clarify tracking retries

## [2.0.0] - 2026-12-11


### Added

- Remove Google Analytics and Tag Manager from the SDK
- Replace RouteResponseError with ResponseShapeError (BVT-450)
- Use both accounts of a wallet that has one per chain family
- Pair MetaMask with MetaMask (Solana) in swap mode


### Changed

- Keep the companion wallet code out of the public API


### Fixed

- Validate v2 bodies strictly where CodeRabbit found gaps (BVT-450)
- Sell only from the connected wallet's chain family in swap mode
- Show why a Solana send failed instead of "Something Went Wrong"
- Keep tracking a recorded transaction past 5 minutes
- Keep "Connect an EVM wallet" clickable before a recipient is entered
- Name the address the API refused in an invalid_address error
- Let the API judge a route's addresses in buildRoute
- Measure the recorded tracking deadline from the start
- Map a Solana send failure before the wallet-rejection rule
- Remove Bitcoin address validation
- Keep the selected token until a streamed balance load completes
- Don't connect a companion after the connection changed
- Don't review a route held for another sender or recipient
- Keep the selected token through a balance load that found nothing
- Test the one-request-at-a-time rule for the companion switch
- Do not open a review for an address the user has replaced
- Leave no half-adopted wallet when a companion switch fails
- Update the latest fetch params at commit
- Price sponsored user operations at the bundler's suggested fees
- Share one copy of each module across entry points (BVT-494)


### Internal

- Cover a JSON string and truncated JSON receipt body (BVT-450)
- Record the burner-wallet test rulings in CLAUDE.md
- Record the ruling that swap mode never hides chains
- Record the ruling that the API judges route addresses
- Record the ruling that the SDK validates no Bitcoin addresses
- Record the ruling that a two-family wallet uses both accounts
- Record the ruling that MetaMask's two accounts are paired too
- Record the ruling that the companion wallet code is internal
- Measure Account Kit's estimate and cover a failed gas price read on a paymaster retry
- Add a 1.x to 2.0 upgrade section to the README


### Other

- Move the SDK to /api/v2 and parse its camelCase route-intent bodies (BVT-450)
- Parse the camelCase balance bodies of /api/v2 (BVT-450)
- Read priceUsd from the v2 price endpoints (BVT-450)
- Use the real Base USDC address in the v2 test fixtures
- Send fromAmountUsd on the route requests (BVT-450)
- Document the /api/v2 move and the renamed public fields (BVT-450)
- Build the price query with URLSearchParams (BVT-450)
- Rename SponsorshipApproval's fields to the v2 names (BVT-450)
- Remove the X-API-Version request header (BVT-450)
- Run unit tests and bundle size budgets in CI
- Record the ruling to replace RouteResponseError with ResponseShapeError (BVT-450)
- Revert "fix: keep "Connect an EVM wallet" clickable before a recipient is entered"
- Revert "fix: sell only from the connected wallet's chain family in swap mode"

## [1.1.19] - 2026-11-16


### Added

- Type every field of the status payload
- Read the refunded flag on a failed transaction


### Fixed

- Make Transaction's block numbers optional
- Send a route on the chain it was built for
- Catch a same-chain self-transfer on non-EVM chains
- Pick a route's send path by its chain, not its `to`
- Rebuild a route by its request's chain when it names none
- Show the send path's own refusals as themselves
- Compare self-transfer tokens by tokenIdentityKey

## [1.1.18] - 2026-11-06


### Fixed

- Approve only what the route plan names
- Check the route's chain after its approvals, not before
- Refuse a route approval with no usable amount
- Word route errors for what every provider answered


### Other

- Branch receipt commits on the refusal code; commit userOps at acceptance
- Commit the replacement hash when the wallet replaces an EVM send
- Pass routeIntentId to send-serialized so the backend commits at broadcast
- Refuse to send a route past its expiresAt, and re-quote it instead
- Document the commit handshake for hosts and contributors
- Judge route expiry on the server's clock, from the response's Date header
- Judge expiry by the latest the server's clock can read

## [1.1.17] - 2026-10-24


### Fixed

- Re-send lost receipts so the progress screen can finish (BVT-261) (#135)
- Native SOL selection, swap side rules, and large-wallet support (#138)
- List a held token once, under Your tokens (BVT-408) (#139)
- Build routes at sign time, send and rebroadcast ourselves, receipt at acceptance (#141)
- Drive both modes' quote refresh from routeRefreshMs (#142)
- Send native SOL as the System Program id
- Show small received amounts instead of rounding to 0
- Show the tx hash on the receipt when no explorer URL exists


### Internal

- Bring staging up to main (v1.1.16) (#131)
- Remove dead code found by knip (#130)
- Publish staging builds under the latest dist-tag (#136)
- Refuse a staging publish that moves latest backward (#137)


### Other

- Add shared Claude Code engineering standards to CLAUDE.md (#133)
- Tyler/bvt 398 vaultsfyi integration cross chain vault deposits (#134)

## [1.1.16] - 2026-09-09


### Added

- Read the backend's invalid_address verdict (#129)


### Internal

- Describe the GA4 analytics wiring


### Other

- Revert "docs: describe the GA4 analytics wiring"
- Revert "docs: describe the GA4 analytics wiring"
- Patch Sol address from wrapped to native.
- Update chain list

## [1.1.15] - 2026-08-28

### Added

- Keep the routing API's verdict instead of one sentence

### Fixed

- Classify route failures from the backend's codes
- Stop rendering raw provider text on the swipe button
- Parse route-error text linearly and validate provider entries
- Classify a route failure before it is flattened to a string
- Refuse a route whose fees exceed its output in every mode
- Load GTM and emit payment events in swap mode
- Refcount container owners so one unmount cannot silence another
- Drop duplicate token symbol from sell input

### Internal

- FullAmount hooks are no longer squid-only
- Load wallet logos from assets.trustware.io
- Hide the fiat payment option on home
- Describe the GA4 analytics wiring

### Other

- Revert "chore(release): v1.1.14"

## [1.1.13] - 2026-08-22

### Fixed

- Never answer a balance lookup from another chain's row

## [1.1.12] - 2026-08-22

### Added

- Report scan partiality, move address calls to v1
- Stream address balances by default

### Fixed

- Stop the progress screen hanging at "confirming"
- Don't offer a dead Swap button while the quote refreshes
- Don't block the SA path on the receipt POST either
- Stop asking to approve SPL tokens
- Hide the Max approval toggle when nothing gets approved
- Only claim approval ownership when the whole plan is covered
- Don't let isEvmAddress narrow a whitespace-padded string
- Surface the provider's failure reason instead of boilerplate
- Send the wrapped-SOL mint for native SOL
- Convert a numeric chain id before inferring its type
- Never sign a route transaction on the wrong chain
- Close the wrong-chain gaps CodeRabbit found
- Show the sell balance for a token picked from the catalog
- Never hide a native balance for want of a catalog entry
- Compare token addresses per chain, not by lowercasing
- Don't fall back to case-folding when the chain type is unknown
- Resolve the native address from either chain type field

### Internal

- Update dependencies within semver ranges
- Announce releases in Slack
- Ping the release channel on publish
- Show the full npm package URL in the Slack card
- Correct the drifted parts and cover what was missing
- Drop the viem install line, trim flow and exports
- Cut the dependency prose and entry-point table
- Drop the bridge-and-call example
- List the events instead of tabling them

## [1.1.11] - 2026-08-17

### Added

- Initialize GTM at the widget root (#95)
- Report approve step receipts for multi-step routes (#97)
- Adopt pending intent status; stop polling on 404 (#96)

### Fixed

- Stop dropping commits and emitting empty release notes (#94)
- Let the caller own the approval decision (BVT-330) (#98)
- Cover the payment path with retry, fix the schedule (#99)
- Populate the status payload, export assertValidPostHook (#100)

## [1.1.10] - 2026-08-03

### Added

- Bridge and Call: optional `hooks.postHook` on `buildRoute`/`buildDepositAddress` executes a destination-chain contract call as soon as bridged funds land (e.g. depositing straight into a vault). New `PostHookRequest` type, plus an exported `assertValidPostHook` that fails fast client-side on a malformed hook. Fully backward compatible — omit `hooks` and nothing changes (#91)
- Automatic ERC20 approvals in `sendRouteTransaction`: reads `route.execution.approvals`, checks the current allowance, sends `approve()` only when it's insufficient, and waits for confirmation before sending the route transaction. Sponsored (Account Kit) routes are skipped — they grant allowance internally via Permit2. New `RouteApproval` type
- Exact landed-amount verification: `Transaction.landed_amount_verified` marks when `toAmountWei` is confirmed on-chain rather than a pre-trade quote estimate (#92)
- Ethereum and Polygon chain parameters for wallet network switching, expanding sponsorship chain coverage
- Exported `BuildRouteBody` and `BuildRouteResponse` types, and the `WALLETS` / `POPULAR_ORDER` wallet constants, from the package root

### Internal

- Bump action-gh-release to v3 for node24 runtime

## [1.1.9] - 2026-07-27

### Added

- Report connected EOA in receipt payload (#89)

### Fixed

- Clean up app-store fallback timeout in mobile wallet deep link
- Fix deeplink for swapMode
- Connect injected wallet in deposit mobile dropdown (#86)

### Internal

- Test and cleanup
- Pin npm to v11 for publish — npm 12.0.0 breaks --provenance
- Publish with npm 12 + co-installed sigstore
- Update LICENSE contact to contact@trustware.io
- Restore canonical Apache 2.0 text, add third-party notices

### Other

- Halliday deeplink
- Solana swap send reliability: fresh blockhash before signing, retry on wallet internal errors
- And theme toggle functions to be controled by app
- Remove unused config flag
- Bump version
- Sm
- Delete unused commented file
- Potential fix for pull request finding 'CodeQL / Stored cross-site scripting'
- Code rabbit fix
- Comment clean up
- Delete pakage-lock
- Add pakage-lock
- Add pakage-lock 2
- Add pakage-lock 3
- Fix formatting with Prettier
- Filter out non deeplink wallets
- Filter out non deeplink wallets for default mode
- Prettier format SwapMode + SwapWalletSelectorDesktop
- Adjust the Config rules (#88)
- Add nib chain

## [1.1.8] - 2026-06-24

### Fixed

- Fetch timeouts, input validation, safe BigInt parsing, remove debug log
- Stream balances
- Sync package-lock with viem/reown bumps
- Drop unused ethers, correct @solana/web3.js version
- Resolve set-state-in-effect lint errors and formatting
- Render staging release notes instead of empty body
- Reserve SOL fees on max, nested rejection code, dead wallet-standard listener

### Internal

- Bump to 1.1.8-staging.1
- Require npm version, document lockfile-sync trap
- Add status header, badges, and ASCII logo
- Polish ASCII banner, refine tagline, trim badges
- Shrink ASCII banner to cyberpunk HUD frame
- Remove stale design-system + roadmap docs, refresh CLAUDE.md
- Npm audit fix — safe transitive security bumps

### Other

- Sponsored tx structure
- OOG error handling and retry
- Monotonic fee escalation in retry loop
- Permit2 fees, etc.
- Dynamic base overrides
- Add test, and extra gas first SA tx
- Cap verificationGasLimit at 2x to satisfy bundler efficiency floor
- Swipe-to-confirm Image Fallback fix
- Exported functions and types from sdk for shillswap
- Undid some changes
- Retry logic for wallet connections
- Merge conflicts
- Npm i
- Swap mode
- Bump staging
- Patch
- Patch events
- Permit 2 bug patches
- Bump staging version
- Format
- Token & chain filtering
- Better token filtering
- Bump version
- Use effect clean up
- Search token fix

## [1.1.7] - 2026-05-20

### Fixed

- Solana wallets not listing in the wallet selector (#72).

## [1.1.6] - 2026-05-19

Released to production as `@trustware/sdk@1.1.6` (`v1.1.6`). Earlier staging
iterations: `1.1.6-staging.1`, `1.1.6-staging.2`, `1.1.6-staging.3`.

### Added

- Warn the user when funds would be sent to a wrong/unintended address (#69).

### Changed

- Block sending the same token to self — a no-op transfer is no longer offered (#68).
- Disconnect the previously connected wallet when the user switches wallets.
- `features.tokensPagination` now defaults to `true`. Consumers that
  explicitly set `features.tokensPagination: false` are unaffected.

### Fixed

- Gate the allowance probe on token↔chain consistency so it no longer fires
  with a mismatched token/chain pair (#70).
- `ImageLoader`: clear `srcIsEmpty` when `src` transitions empty → non-empty,
  so the fallback no longer renders alongside the successfully-loaded image (#71).
- Chain support corrections.
- TrustWallet connection fix.

### Internal

- Removed dead `getEvmAccount` / `toHexChainId` helpers and a stale
  `eslint-disable`; console-log cleanup. No runtime behavior change.

## [1.1.5] - 2026-05-09

### Changed

- Wired WalletConnect into the wallet manager so connection state is shared.
- Refactored wallet modules to barrel imports.

### Fixed

- Corrected the "Enter an amount" copy on the Home screen.

## [1.1.4] - 2026-05-07

### Added

- Change destination chain and token at runtime.
- GTM / GA4 analytics wiring with per-environment GTM ID.

### Changed

- Release flow is now tag-driven (pushing a version tag publishes; branch
  pushes never publish). CI must pass before a tag is cut.
- CI and publish workflows bumped to Node 24 and actions v5.

### Fixed

- Source the WalletConnect project ID from the environment instead of a
  hardcoded value.
- Fall back to `"unknown"` in the `payment_completed` analytics payload
  instead of dropping the event.

### Security

- `npm audit fix` cleared all outstanding Dependabot alerts.

## [1.1.1] - 2026-03-24

Baseline release. `1.1.2` was a release-pipeline-only publish (npm trusted
publishing, provenance, CI gating) with no SDK changes; `1.1.3` was never
released to production (staging prereleases only). The next production
release after `1.1.1` was `1.1.4`.
