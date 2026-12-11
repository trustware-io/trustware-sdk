export * from "./bridges";
export * from "./connect";
// Named, not `export *`: manager.ts also exports what only the SDK's own
// wallet code may call (replaceConnectedExtensionWallet).
export {
  walletManager,
  useWireDetectionIntoManager,
  useWalletConnectConnect,
  useWalletInfo,
  useWalletExternalDisconnect,
  type WalletSnapshot,
} from "./manager";
export * from "./adapters";
export * from "./solana";
export {
  useWalletDetection,
  useIsMobile,
  createWalletConnectEntry,
  buildDetectedWalletFromProvider,
} from "./detect";
export { autoDetectWallet } from "./eipWallets";
export { WALLETS, POPULAR_ORDER } from "./metadata";
export {
  formatDeepLink,
  formatWalletConnectDeepLink,
  formatWalletConnectDeepLinkForWallet,
} from "./deepLink";
// export {
//   connectWalletConnect,
//   disconnectWalletConnect,
//   getWalletConnectProvider,
//   isWalletConnectConfigured,
//   isWalletConnectConnected,
//   walletConnectEvents,
// } from "./walletconnect";
