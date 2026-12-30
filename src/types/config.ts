import { TrustwareError } from "src/errors/TrustwareError";
import { TrustwareTheme, TrustwareWidgetMessages } from "./theme";
import { TrustwareEvent } from "src/events/events";
import { Transaction } from "./routes";

/** WalletConnect configuration options (all optional - SDK has built-in defaults) */
export type WalletConnectConfig = {
  /** Override the built-in WalletConnect project ID (optional - SDK includes one) */
  projectId?: string;
  /** Chain IDs to support (defaults to [1] for Ethereum mainnet) */
  chains?: number[];
  /** Optional chain IDs (chains that can be switched to) */
  optionalChains?: number[];
  /** dApp metadata shown in wallet */
  metadata?: {
    name: string;
    description?: string;
    url: string;
    icons?: string[];
  };
  /** Custom relay URL (defaults to WalletConnect's relay) */
  relayUrl?: string;
  /** Whether to show our custom QR modal (default: true) */
  showQrModal?: boolean;
  /** Disable WalletConnect entirely (default: false) */
  disabled?: boolean;
};

/** Resolved WalletConnect config with defaults applied */
export type ResolvedWalletConnectConfig = {
  projectId: string;
  chains: number[];
  optionalChains: number[];
  metadata: {
    name: string;
    description: string;
    url: string;
    icons: string[];
  };
  relayUrl?: string;
  showQrModal: boolean;
};

/** Destination/source route defaults. Required in "deposit" mode; optional (and only
 * partially meaningful) in "swap" mode, where chains/tokens are chosen entirely in-widget. */
export type RoutesConfig = {
  toChain: string; // Default destination chain
  toToken: string; // Default destination token
  fromToken?: string; // Default source token (optional)
  fromChain?: string; // Default source chain (optional)
  fromAddress?: string; // Default source address (optional)
  toAddress?: string; // Default destination address (optional; can be updated later via Trustware.setDestinationAddress)
  /** Slippage in percent, up to 5. Deposits use 1 when it isn't set. The swap
   *  widget starts at it, or at 0.5, until the user picks their own. */
  defaultSlippage?: number;
  options?: {
    routeRefreshMs?: number; // Quote refresh interval in ms, both modes (optional, default 60000)
    fixedFromAmount?: string | number;
    minAmountOut?: string | number;
    maxAmountOut?: string | number;
  };
};

type CommonConfigOptions = {
  apiKey: string; // Required API key for authentication
  autoDetectProvider?: boolean; // Whether to auto-detect wallet provider (optional, default: false.)
  theme?: TrustwareTheme; // "light" | "dark" | "system" (default: "system")
  messages?: Partial<TrustwareWidgetMessages>; // Optional message customization
  retry?: RetryConfig; // Optional retry configuration for rate-limited requests
  walletConnect?: WalletConnectConfig; // Optional WalletConnect configuration
  features?: FeatureFlags; // Optional feature rollout controls

  onError?: (error: TrustwareError) => void;
  onSuccess?: (transaction: Transaction) => void;
  onEvent?: (event: TrustwareEvent) => void;
};

export type TrustwareConfigOptions = CommonConfigOptions &
  (
    | {
        /** Default mode: bridge/top-up to a preconfigured destination chain+token. */
        mode?: "deposit";
        routes: RoutesConfig;
      }
    | {
        /** Swap mode: from/to chain+token are chosen entirely in-widget; `routes` is not required. */
        mode: "swap";
        routes?: Partial<RoutesConfig>;
      }
  );

export type ResolvedTrustwareConfig = {
  apiKey: string;
  mode: "deposit" | "swap";
  routes: {
    toChain: string;
    toToken: string;
    fromToken?: string;
    fromAddress?: string;
    toAddress?: string;
    defaultSlippage: number; // resolved
    /** The host's `defaultSlippage`, resolved. Undefined when it set none. */
    configuredSlippage?: number;
    options: {
      /** Resolved: the host's interval, or `DEFAULT_ROUTE_REFRESH_MS`. */
      routeRefreshMs: number;
      fixedFromAmount?: string | number;
      minAmountOut?: string | number;
      maxAmountOut?: string | number;
    };
  };
  autoDetectProvider: boolean;
  theme: TrustwareTheme;
  messages: TrustwareWidgetMessages;
  retry: ResolvedRetryConfig;
  walletConnect?: ResolvedWalletConnectConfig | WalletConnectConfig | undefined;
  features: ResolvedFeatureFlags;
  onError?: (error: TrustwareError) => void;
  onSuccess?: (transaction: Transaction) => void;
  onEvent?: (event: TrustwareEvent) => void;
};

/** A token identified by address + chain ID. Used for swap mode configuration. */
export type SwapTokenRef = {
  /**
   * An EVM contract, an SPL mint, or the chain's native address: `0xeeee…`
   * on EVM chains, `11111111111111111111111111111111` for native SOL.
   */
  address: string;
  /**
   * The chain's id as the routes catalog lists it: a number for EVM chains
   * (8453 for Base), the catalog's string id otherwise ("solana-mainnet-beta").
   */
  chainId: number | string;
};

export type FeatureFlags = {
  tokensPagination?: boolean;
  balanceStreaming?: boolean;
  /**
   * @deprecated Use top-level `mode: "swap"` on `TrustwareConfigOptions` instead. Still
   * supported for backward compatibility and treated as equivalent to `mode: "swap"`.
   */
  swapMode?: boolean;
  /**
   * Pre-selects the destination token in swap mode. When set, the widget opens
   * with this token already chosen as the "buy" side.
   * Example: `{ address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", chainId: 8453 }` (Base USDC)
   */
  swapDefaultDestToken?: SwapTokenRef;
  /**
   * When true (and `swapDefaultDestToken` is set), the destination token is fixed
   * and the user cannot change it. The "select token to buy" button is disabled.
   */
  swapLockDestToken?: boolean;
  /**
   * Restricts the destination ("buy") token selector to only these tokens. The user
   * can still sell any token from their wallet; only the buy side is limited.
   * Each entry is a token address + chain ID pair. When omitted, all tokens are selectable.
   * Example: `[{ address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", chainId: 1 }]`
   */
  swapAllowedDestTokens?: SwapTokenRef[];
  /**
   * Enables vault deposits (BVT-398) — an "Earn" entry point (shown once a
   * wallet is connected) that lets the user pick a yield vault as the
   * destination instead of a plain token, then forwards to the normal swap
   * flow with the destination pre-populated to that vault's asset. Off by
   * default; omit entirely to disable.
   */
  vaultDeposits?: VaultDepositsConfig;
};

/**
 * How a client offers vault deposits (BVT-398). Two mutually exclusive
 * modes — pick one:
 * - `curated`: the client supplies an explicit vault whitelist. No
 *   discovery call is made; only `getVaultDetails` is used, to display
 *   APY/TVL for each listed vault.
 * - `open`: the user browses vaults via `searchVaults`, bounded by the
 *   floor filters below (an unfiltered "every vault vaults.fyi knows about"
 *   is never what a real caller wants).
 */
export type VaultDepositsConfig =
  | {
      mode: "curated";
      /** The client's own whitelist — must be non-empty. */
      curated: { vaultId: string; network: string }[];
    }
  | {
      mode: "open";
      open?: {
        minTvl?: number;
        minApy?: number;
        allowedProtocols?: string[];
        disallowedProtocols?: string[];
        /** Let the user paste a vaultId/network directly instead of picking from search results. Defaults to true. */
        allowManualEntry?: boolean;
      };
    };

export type ResolvedFeatureFlags = {
  tokensPagination: boolean;
  balanceStreaming: boolean;
  swapMode: boolean;
  swapDefaultDestToken: SwapTokenRef | null;
  swapLockDestToken: boolean;
  swapAllowedDestTokens: SwapTokenRef[] | null;
  vaultDeposits: VaultDepositsConfig | null;
};

export const DEFAULT_SLIPPAGE = 1; // Default slippage percentage
export const DEFAULT_AUTO_DETECT_PROVIDER = false; // Default auto-detect provider setting

// Rate limit types for SDK rate limit handling
export type RateLimitInfo = {
  /** Maximum requests allowed in the current window */
  limit: number;
  /** Requests remaining in the current window */
  remaining: number;
  /** Unix timestamp when the rate limit window resets */
  reset: number;
  /** Seconds until rate limit resets (only present on 429 responses) */
  retryAfter?: number;
};

/**
 * Rate limit *observability*. Retry timing itself is not configurable: the
 * limit is enforced server-side per API key, so the only retry schedule that
 * can actually succeed is the one the server dictates through Retry-After.
 * Tuning it client-side could only make requests fail sooner or hammer a
 * limit that is already closed — see RETRY_POLICY.
 */
export type RetryConfig = {
  /** Callback when rate limit info is received from server */
  onRateLimitInfo?: (info: RateLimitInfo) => void;
  /** Callback when rate limit is hit (429 received) */
  onRateLimited?: (info: RateLimitInfo, retryCount: number) => void;
  /** Callback when remaining requests fall below threshold */
  onRateLimitApproaching?: (info: RateLimitInfo, threshold: number) => void;
  /** Threshold for onRateLimitApproaching callback (default: 5) */
  approachingThreshold?: number;
};

export type ResolvedRetryConfig = {
  approachingThreshold: number;
  onRateLimitInfo?: (info: RateLimitInfo) => void;
  onRateLimited?: (info: RateLimitInfo, retryCount: number) => void;
  onRateLimitApproaching?: (info: RateLimitInfo, threshold: number) => void;
};

export const DEFAULT_RETRY_CONFIG: ResolvedRetryConfig = {
  approachingThreshold: 5,
};

/**
 * The one retry number the SDK chooses for itself: the total time it will
 * spend waiting out rate limits before handing the caller a RateLimitError.
 *
 * Everything else — how long to wait, and so whether to retry at all — is read
 * off the response. The limit is per API key and settable per key server-side
 * (rate_limit_per_min), and the backend reports the state of *that* key on
 * every response: X-RateLimit-Limit / -Remaining / -Reset, plus Retry-After on
 * a 429. A schedule hardcoded here could only disagree with it.
 *
 * This budget stays client-side because the server cannot know it: it is a
 * property of the caller, not of the key. A payment widget cannot sit on a
 * spinner for the minute a fresh window might be away, so past the budget the
 * SDK stops and reports the wait (retriesExhausted: false, retryAfter set) for
 * the app to render.
 */
export const RATE_LIMIT_WAIT_BUDGET_MS = 10_000;

export const DEFAULT_FEATURE_FLAGS: ResolvedFeatureFlags = {
  tokensPagination: true,
  // On by default: an address scan covers every configured chain and takes
  // seconds end to end, so streaming turns one long wait into a wallet that
  // fills in as results land — first chunk in ~200ms against a ~2.3s buffered
  // response, measured on a live backend.
  //
  // Safe to default because the path degrades on its own: a backend with
  // BALANCE_STREAM_ENABLED off refuses the stream, and the SDK falls back to
  // the buffered endpoint (emitting balance_stream_fallback), as does any
  // runtime whose fetch has no readable body — React Native, most notably.
  // The cost of defaulting ahead of a backend is one refused request per scan.
  balanceStreaming: true,
  swapMode: false,
  swapDefaultDestToken: null,
  swapLockDestToken: false,
  swapAllowedDestTokens: null,
  vaultDeposits: null,
};
