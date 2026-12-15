import { TxRequest } from "src/core/routes";

export type RouteParams = {
  fromChain: string;
  toChain: string;
  fromToken: string;
  toToken: string;
  fromAmount: string | number;
  fromAddress: string;
  toAddress: string;
  slippage?: number;
};

export type RouteIntent = {
  id: string;
  fromChainId: string | number;
  toChainId: string | number;
  fromToken: string;
  toToken: string;
  fromAddress: string;
  toAddress: string;
  fromAmountWei: string | number;
  quoteToAmountWei: string | number;
  minToAmountWei: string | number;
  /** Trustware's own request ID (a UUID) for the call that created this
   *  intent — the same value the response carried in `X-Request-Id`, so it is
   *  the ID to quote in a Trustware support request. Absent on intents
   *  created before it was split from `providerRequestId`. */
  requestId?: string;
  /** The routing provider's own correlation ID: Squid `requestId`, LiFi/Relay
   *  route id, or Khalani's `{quoteId,routeId}` composite — the ID *that
   *  provider's* status API and support recognise. Absent when the winning
   *  provider returned none. */
  providerRequestId?: string;
  routeRaw?: unknown;
  status: "created" | "submitted" | "bridging" | "success" | "failed";
  createdDate: Date | string;
  updatedDate: Date | string;
};

/**
 * A status payload from `getStatus`/`pollStatus`.
 *
 * Every field except `status` is optional, because a `"pending"` payload is a
 * stub — the intent exists but no receipt has landed, so there is no
 * transaction row to describe yet. Check `status` before reading anything
 * else.
 *
 * `getStatus` parses the API's `/route-intent/{id}/status` body into this
 * type (`parseTransactionStatus` in core/statusWire.ts), so every field here
 * is the one the API sent under the same name, except where the field's doc
 * says otherwise: `quoteToAmountUSD`, `approvedSponsoredGasUSD`,
 * `gasSponsoredUSD`, `actualSponsoredGasUSD` and `isGMPTransaction` are the
 * API's `...Usd` and `isGmpTransaction`, and `createdDate` and `updatedDate`
 * are its `createDate` and `updateDate`. A payload field this type does not
 * name is not carried over.
 */
export type Transaction = {
  id?: string;
  intentId?: string;
  /** The Client Dashboard project the intent belongs to. */
  projectId?: string;
  /** ID of the SDK key that built the route — the key's ID, never the key. */
  sdkApiKeyId?: string;
  /** True when the intent was built with a Trustware SDK key. Backends before
   *  quicklinks_v1#348 always sent `false` on the status payload. */
  sdkRequest?: boolean;
  fromAddress?: string;
  toAddress?: string;
  /** Connected wallet (EOA) that originated the payment when the sender is a
   *  smart account. */
  originEoa?: string;
  fromChainId?: string | number;
  toChainId?: string | number;
  sourceTxHash?: string;
  destTxHash?: string;
  /** Trustware's own request ID (a UUID), copied from the intent. Optional:
   *  absent on a "pending" payload, and on rows created before it was split
   *  from `providerRequestId`. */
  requestId?: string;
  /** The routing provider's own correlation ID, copied from the intent — what
   *  that provider's status API polls with. See
   *  RouteIntent.providerRequestId. */
  providerRequestId?: string;
  /** The routing provider's quote ID, when it issued one. */
  providerQuoteId?: string;
  /** How far the commit endpoint got proving the payer authorized the
   *  transaction. `"unverified"` means the check could not reach an answer,
   *  not that it failed: a definite mismatch is refused at commit instead. */
  senderVerification?: SenderVerification;
  /** The short reason behind `senderVerification`, e.g. "erc7710 delegation
   *  redemption" or the RPC error that made the check inconclusive. */
  senderVerificationDetail?: string;
  /** The routing provider used for this route, as a runtime value. */
  routingProvider?: string;
  transactionRequest?: unknown;
  /**
   * "pending" means the intent exists but no receipt has been submitted yet —
   * the backend returns it (HTTP 200) instead of the old 404 so pollers can
   * tell "not ready yet, keep polling" apart from "unknown intent" (a real
   * 404, which means stop polling). A pending response carries only
   * `intentId`, `status`, `intentStatus`, `createDate`, `expiresAt` and
   * — once the intent has an execution step plan — `steps`; every other
   * field here is absent until a receipt lands.
   *
   * - `"submitted"`, `"bridging"`: a receipt landed and the payment is in
   *   flight. Keep polling.
   * - `"success"`, `"failed"`: terminal.
   * - `"expired"`: terminal. Nothing was committed for the intent within
   *   24 hours of its expiry. A late commit still works after that.
   *
   * The backend may add values. A status not named here means "not
   * finished": keep polling.
   */
  status:
    "pending" | "submitted" | "bridging" | "success" | "failed" | "expired";
  /**
   * When the route intent stops being usable (RFC 3339). Present while
   * nothing has been committed for it; once a receipt lands the payload
   * describes the transaction instead.
   */
  expiresAt?: string;
  /** The intent's own lifecycle state. Only on a `"pending"` or `"expired"`
   *  payload. */
  intentStatus?: IntentLifecycleStatus;
  /** The intent's execution plan: one `"approve"` step per required
   *  allowance, then the route's own `"main"` transaction. Present once the
   *  intent has a plan, including on a `"pending"` payload, so a resuming
   *  client can see an approval already landed. */
  steps?: IntentExecutionStep[];
  /** Expected destination USD value from the quote, as a decimal string. */
  quoteToAmountUSD?: string;
  statusRaw?: unknown;
  routePath?: unknown;
  routeStatus?: unknown;
  /**
   * Exact once landedAmountVerified is true; otherwise a pre-trade quote
   * estimate copied in when the transaction was submitted — neither Squid's
   * nor LiFi's status API carries a real landed-amount field, so the
   * backend confirms it by reading the destination chain directly instead
   * (see BVT-246). Check `landedAmountVerified` before auto-continuing
   * on this value.
   */
  toAmountWei?: string | number;
  /** True once toAmountWei has been confirmed on-chain rather than being the
   *  pre-trade quote estimate. */
  landedAmountVerified?: boolean;
  /**
   * True when the routing provider could not complete the route and returned
   * the input to the sender. `status` is then always "failed": a refund is a
   * failure where the user keeps their funds, less fees. The refund can
   * arrive as a different token from the one sent; `statusRaw` holds the
   * provider's details. Absent from backends older than this field, so treat
   * a missing value as unknown, not as "not refunded".
   */
  refunded?: boolean;
  /** Block the source transaction was mined in. Absent until Trustware has
   *  confirmed it, and on a cross-chain route whose provider reports no
   *  block. */
  fromChainBlock?: number;
  /** Block the funds landed in on the destination chain. Absent until the
   *  route settles, on a cross-chain route whose provider reports no block,
   *  and on a reverted same-chain transaction. */
  toChainBlock?: number;
  fromChainTxUrl?: string;
  toChainTxUrl?: string;
  gasStatus?: string;
  isGMPTransaction?: boolean;
  axelarTransactionUrl?: string;

  /** The API's `createDate`. */
  createdDate: Date | string;
  /** The API's `updateDate`. Absent on a `"pending"` payload. */
  updatedDate?: Date | string;
  timeSpentMs?: number;
  /** How many times Trustware has polled the routing provider for this
   *  transaction. */
  pollAttempt?: number;
  /** When Trustware next checks the routing provider (RFC 3339). */
  nextPollAt?: string;

  /** True when a paymaster sponsored the route's gas. Present on every
   *  transaction payload. */
  gasSponsored?: boolean;
  /** The rest are present only on a sponsored route. */
  sponsorshipRequestId?: string;
  sponsorshipStatus?: SponsorshipStatus;
  paymasterRuleId?: string;
  paymasterAddress?: string;
  /** Maximum gas cost approved, in USD, as a decimal string (the API's
   *  `approvedSponsoredGasUsd`). `gasSponsoredUSD` (`gasSponsoredUsd`) carries
   *  the same value. */
  approvedSponsoredGasUSD?: string;
  gasSponsoredUSD?: string;
  /** Gas cost actually paid, in USD, once known (`actualSponsoredGasUsd`). */
  actualSponsoredGasUSD?: string;
  /** Maximum gas cost approved, in the chain's smallest native unit. */
  approvedSponsoredGasWei?: string;
  /** Gas cost actually paid, in the chain's smallest native unit, once
   *  known. */
  actualSponsoredGasWei?: string;
  /** The sponsored user operation's hash. */
  sponsorshipUserOperationHash?: string;
};

/** Values of `Transaction.senderVerification`. */
export type SenderVerification = "verified" | "unverified" | "skipped";

/** Values of `Transaction.intentStatus`. */
export type IntentLifecycleStatus =
  "created" | "submitted" | "bridging" | "success" | "failed" | "expired";

/** Values of `Transaction.sponsorshipStatus`. */
export type SponsorshipStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "submitted"
  | "settled"
  | "failed"
  | "expired";

/**
 * One step of an intent's execution plan, from `Transaction.steps`.
 *
 * Parsed from the API's step objects by `parseExecutionStep`
 * (core/statusWire.ts); `createdDate` and `updatedDate` are the API's
 * `createDate` and `updateDate`.
 */
export type IntentExecutionStep = {
  /** Position in the plan. */
  stepIndex: number;
  stepKind: "approve" | "main";
  /** The chain the step runs on. */
  chainId: string;
  /** A step stays `"planned"` until its transaction hash is reported. */
  status: "planned" | "submitted" | "confirmed" | "failed" | "skipped";
  /** Absent while the step is `"planned"`. */
  txHash?: string;
  /** Plan snapshot. An `"approve"` step carries the token, spender and
   *  exact amount to approve; a `"main"` step may carry other keys. */
  detail?: { token?: string; spender?: string; amount?: string } & Record<
    string,
    unknown
  >;
  createdDate: string;
  updatedDate: string;
};

// export type BuildRouteResult = {
//   intentId: string;
//   route: {
//     estimate: {
//       fromAmount: string;
//       toAmount: string;
//       fromAmountUSD?: string;
//       toAmountUSD?: string;
//       toAmountMinUSD?: string;
//       minimumReceived?: string;
//       fees?: any;
//       route?: any;
//     };
//     transactionRequest: {
//       to: string;
//       data: string;
//       value?: string;
//       chainId?: string;
//       fromAmountUSD?: string;
//       toAmountMinUSD?: string;
//     };
//   };
// };

/** Approval in the signed v2 response from POST /paymaster/sponsor-calldata. */
export type SponsorshipApproval = {
  clientId: string;
  programId: string;
  sdkKeyId: string;
  sender: string;
  callDataHash: string;
  chainId: string;
  maxCost: string;
  validAfter?: string;
  validUntil?: string;
  nonce: string;
  entryPoint: string;
  paymaster: string;
  verificationGasLimit?: string;
  postOpGasLimit?: string;
};

/**
 * Preliminary paymaster eligibility on a built route. Only POST
 * /paymaster/sponsor-calldata can approve the final UserOperation, once
 * its sender, wrapped calldata and maximum cost are known.
 */
export type RouteSponsorship = {
  paymaster: string;
  entryPoint: string;
  chainId: string;
};

/**
 * A destination-chain contract call to execute automatically once bridged
 * funds land — e.g. depositing straight into a vault instead of a plain
 * wallet transfer. Entirely optional: omit `hooks` on `BuildRouteBody`
 * altogether and nothing about existing `buildRoute`/`buildDepositAddress`
 * behavior changes.
 *
 * There are two ways to tell the backend how much the call should act on:
 * - `fundAmount`: a fixed amount you already know ahead of time, with
 *   `callData` ABI-encoded for that exact number.
 * - `fullAmount: true` + `amountInputPos`: lets the backend fill in the
 *   landed amount for you — useful when the exact bridged amount can't be
 *   known in advance. Squid patches `callData` at execution time; for every
 *   other provider the backend prices the bridge first and patches
 *   `callData` with the quoted minimum before building the route. Either
 *   way the mode is served, so it no longer narrows which providers can
 *   route the request.
 *
 * Pick one of the two amount modes; you don't need both.
 */
export type PostHookRequest = {
  /** Contract address to call on the destination chain. */
  target: string;
  /** ABI-encoded calldata for the call. */
  callData: string;
  /** msg.value to send with the call, in wei — only for native-value calls. */
  value?: string;
  /** Token the call acts on. Defaults to the route's `toToken`. */
  fundToken?: string;
  /** Fixed amount (wei). Required unless `fullAmount` is set. */
  fundAmount?: string;
  /** Let the backend patch `callData` with the landed amount. */
  fullAmount?: boolean;
  /** Required when `fullAmount` is true — the ABI arg index to patch. Must be a static (non-dynamic) argument. */
  amountInputPos?: number;
  /**
   * Gas limit hint for the call. Optional for Squid and Relay, but required
   * to keep this request eligible for LiFi — include it unless you're
   * intentionally excluding LiFi.
   */
  estimatedGas?: string;
  /**
   * Set this when `target` needs to pull `fundToken` via `transferFrom` (the
   * common ERC20 vault-deposit case) — usually the same address as `target`
   * itself. On Squid and Relay, an `approve()` call is automatically
   * prepended before your call, for the same amount your call acts on. On
   * LiFi, this is passed through as-is; LiFi's own execution engine handles
   * the approval. Leave unset for native-asset calls, which never need an
   * approval.
   */
  toApprovalAddress?: string;
  /** Where bridged funds go if the call fails (LiFi only). */
  toFallbackAddress?: string;
  description?: string;
};

/**
 * Deposit into a vault as the route's destination action, in place of a
 * hand-assembled {@link PostHookRequest}. The backend resolves this into one
 * itself via vaults.fyi (BVT-398) — you never build or see the deposit
 * calldata. Mutually exclusive with `hooks` on {@link BuildRouteBody}: a
 * vault deposit builds its own postHook, so sending both is ambiguous about
 * which one should run.
 */
export type VaultDepositRequest = {
  /** vaults.fyi vault identifier — its contract address. */
  vaultId: string;
  /**
   * A vaults.fyi network identifier (e.g. "base"), not guaranteed to match
   * this SDK's own chain key for the same chain — use whatever
   * `VaultSummary.network.name` reports for a vault you got from
   * `searchVaults`/`getVaultDetails`.
   */
  network: string;
};

export type RouteEstimate = {
  fromAmount?: string;
  toAmount?: string;
  toAmountMin?: string;
  fromAmountUsd?: string;
  toAmountUsd?: string;
  totalFeesUsd?: string;
  toAmountMinUsd?: string;
  fees?: unknown[];
};

/**
 * An ERC20 allowance that must be granted before `execution.transaction` can
 * succeed — e.g. bridging from USDC instead of a native asset. `sendRouteTransaction`
 * checks and grants these automatically; you only need this if you're
 * building the transaction lifecycle yourself.
 */
export type RouteApproval = {
  chainId?: string;
  tokenAddress?: string;
  spender?: string;
  amount?: string;
};

export type RoutePlan = {
  estimate?: RouteEstimate;
  execution?: { transaction?: TxRequest; approvals?: RouteApproval[] };
  steps?: unknown[];
  provider?: string;
  /** The winning provider's own correlation ID, not Trustware's — it is
   *  absent when that provider issued none, and it is what lands on the
   *  intent as `providerRequestId`. Trustware's request ID for the same call
   *  comes back in the `X-Request-Id` response header (the provider's is also
   *  mirrored there as `X-Provider-Request-Id`). */
  requestId?: string;
  reliabilityScore?: number;
  diagnostics?: { rawPayload?: unknown };
  sponsorship?: RouteSponsorship;
};

export type BuildRouteResult = {
  intentId: string;
  txReq: TxRequest;
  actions: unknown[];
  finalExchangeRate: {
    fromAmountUSD?: string;
    toAmountMinUSD?: string;
  };
  route: RoutePlan | undefined;
  sponsorship?: RouteSponsorship;
  /**
   * When this route stops being sendable, in the server's time. Past it
   * the SDK refuses to send it (`RouteExpiredError`): build a new route
   * instead. Wire field: `expiresAt`, RFC 3339.
   */
  expiresAt: Date;
  /**
   * How far the server's clock was ahead of this device's when the route
   * arrived, in ms, from the response's `Date` header. Expiry is judged as
   * `Date.now() + serverClockOffsetMs + 999 >= expiresAt` (the 999 ms
   * covers the header's truncation to the second), so a device clock that
   * is off doesn't change it.
   */
  serverClockOffsetMs: number;
};
