/* global console, process */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = process.cwd();

function readText(path) {
  return readFileSync(resolve(repoRoot, path), "utf8");
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function expectFile(path) {
  assert(existsSync(resolve(repoRoot, path)), `Missing required file: ${path}`);
}

function expectIncludes(path, snippet) {
  const text = readText(path);
  assert(
    text.includes(snippet),
    `Expected ${path} to include: ${snippet}`
  );
}

function expectExcludes(path, snippet) {
  const text = readText(path);
  assert(
    !text.includes(snippet),
    `Expected ${path} not to include: ${snippet}`
  );
}

const packageJson = JSON.parse(readText("package.json"));

const expectedSourceEntries = ["src/index.ts", "src/core.ts", "src/wallet.ts", "src/widget.tsx"];
expectedSourceEntries.forEach(expectFile);

const exportedSubpaths = Object.keys(packageJson.exports ?? {});
[".", "./core", "./wallet", "./react", "./constants", "./types"].forEach((subpath) => {
  assert(
    exportedSubpaths.includes(subpath),
    `package.json is missing expected export subpath: ${subpath}`
  );
});

expectIncludes("src/index.ts", 'export { Trustware, TrustwareCore } from "./core";');
expectIncludes("src/index.ts", 'export { TrustwareWidget } from "./widget/";');
expectIncludes("src/index.ts", 'export { TrustwareProvider, useTrustware } from "./provider";');
expectIncludes("src/index.ts", 'export { TrustwareError } from "./errors/TrustwareError";');

// Signed off 2026-10-16: the review-then-send pair hosts need for Solana
// routes. Named exports and types live on ./core only, not the root.
expectIncludes(
  "src/core/index.ts",
  'export { buildRouteForReview, sendReviewedRoute } from "./signTimeRoute";'
);
expectIncludes(
  "src/core/index.ts",
  'export type {\n  BuiltRoute,\n  ReviewedRouteSend,\n  MaterialRouteChange,\n  SendReviewedRouteOptions,\n  SigningRetry,\n} from "./signTimeRoute";'
);
expectIncludes("src/core/index.ts", "  buildRouteForReview,\n");
expectIncludes("src/core/index.ts", "  sendReviewedRoute,\n");
// Signed off 2026-10-16: the onRetry option for the Solana re-sign.
for (const name of [
  "BuiltRoute",
  "ReviewedRouteSend",
  "MaterialRouteChange",
  "SendReviewedRouteOptions",
  "SigningRetry",
]) {
  expectExcludes("src/index.ts", name);
}

// Signed off 2026-10-16: the SDK's adapters report the first accepted send.
// routeIntentId (BVT-251, the commit handshake) awaits sign-off in its PR.
expectIncludes(
  "src/types/wallets.ts",
  "    options?: {\n      onAccepted?: (signature: string) => void;\n      routeIntentId?: string;\n    }\n  ): Promise<string>;"
);

// Signed off 2026-12-04: one error for a response that breaks the contract,
// on the root and ./core. It replaced RouteResponseError, which must not
// come back as a second name for the same failure.
expectIncludes("src/core/index.ts", 'export { ResponseShapeError } from "./wire";');
expectIncludes("src/index.ts", "  ResponseShapeError,\n");
for (const path of ["src/index.ts", "src/core/index.ts"]) {
  expectExcludes(path, "RouteResponseError");
}

// Ruled 2026-12-04: the companion-wallet code is internal. The wallets
// barrel names what it takes from ./manager, because manager.ts also exports
// replaceConnectedExtensionWallet for the SDK's own wallet code, and it never
// re-exports ./companion.
expectExcludes("src/wallets/index.ts", 'export * from "./manager"');
expectIncludes(
  "src/wallets/index.ts",
  'export {\n  walletManager,\n  useWireDetectionIntoManager,\n  useWalletConnectConnect,\n  useWalletInfo,\n  useWalletExternalDisconnect,\n  type WalletSnapshot,\n} from "./manager";'
);
for (const path of ["src/wallets/index.ts", "src/index.ts"]) {
  expectExcludes(path, "ompanion");
}

expectIncludes("src/widget/index.tsx", "TrustwareWidgetV2 as TrustwareWidget");
expectIncludes("src/core.ts", 'export * from "./core/index";');
expectIncludes("src/wallet.ts", 'export * from "./wallets/index";');
expectIncludes("src/widget.tsx", 'export * from "./widget/index";');

console.log("Public surface checks passed.");
