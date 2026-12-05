import { useCallback, useEffect, useRef, useState } from "react";
import { useSyncExternalStore } from "react";
import {
  companionAddress,
  companionOfConnection,
  companionRole,
  switchToCompanion,
  type CompanionSwitch,
} from "src/wallets/companion";
import { walletManager } from "src/wallets/manager";

/** Where the switch to the companion that must send stands. */
export type CompanionSender =
  | { kind: "not_needed" }
  | { kind: "switching"; walletName: string }
  | { kind: "refused"; walletName: string; message: string };

/**
 * Uses both accounts of a wallet app that has one on each chain family
 * (CLAUDE.md, "A wallet app with an account on both chain families uses
 * both"). When the sell chain is the companion's family, the companion is
 * connected in the wallet's place. When the buy chain is, its address is
 * offered as the receive address.
 */
export function useCompanionWallet(params: {
  walletAddress: string | null;
  fromFamily: string | undefined;
  toFamily: string | undefined;
}): {
  sender: CompanionSender;
  retrySenderSwitch: () => void;
  receiveAddress: string | null;
} {
  const { walletAddress, fromFamily, toFamily } = params;
  const snapshot = useSyncExternalStore(
    (onChange) => walletManager.onChange(onChange),
    () => walletManager.snapshot,
    () => walletManager.snapshot
  );
  // The wallet and its companion come from the same snapshot: mid-switch the
  // manager already holds the next wallet, and mixing the two views would
  // pair a wallet with itself. Only the detected list is read live, since
  // detection can finish without a status change.
  const companion = companionOfConnection(snapshot, walletManager.detected);
  const role = companionRole({
    walletFamily: snapshot.wallet?.ecosystem ?? null,
    companionFamily: companion?.family ?? null,
    fromFamily,
    toFamily,
  });
  const pairKey =
    companion && snapshot.connectedWalletId
      ? `${snapshot.connectedWalletId}:${walletAddress ?? ""}>${companion.wallet.meta.id}`
      : null;

  // ── The companion sends ──────────────────────────────────────────────────
  const switchKey = role === "sends" ? pairKey : null;
  const [settled, setSettled] = useState<{
    key: string;
    result: CompanionSwitch;
  } | null>(null);
  const switchInFlight = useRef<string | null>(null);

  useEffect(() => {
    if (!switchKey) {
      // A refusal is forgotten once the sell chain no longer needs the
      // companion, so picking such a token again asks the wallet again.
      setSettled(null);
      return;
    }
    if (settled?.key === switchKey) return;
    // One request at a time, whatever its key: the wallet gets no
    // overlapping prompts. Settling reruns this effect, which then asks for
    // the current key.
    if (switchInFlight.current !== null) return;
    switchInFlight.current = switchKey;
    void switchToCompanion().then((result) => {
      switchInFlight.current = null;
      setSettled({ key: switchKey, result });
    });
  }, [switchKey, settled]);

  const retrySenderSwitch = useCallback(() => setSettled(null), []);

  // ── The companion receives ───────────────────────────────────────────────
  const receiveKey = role === "receives" ? pairKey : null;
  const [received, setReceived] = useState<{
    key: string;
    address: string | null;
  } | null>(null);

  useEffect(() => {
    if (!receiveKey) return;
    let cancelled = false;
    void companionAddress().then((result) => {
      if (cancelled) return;
      switch (result.kind) {
        case "address":
          setReceived({ key: receiveKey, address: result.address });
          return;
        case "no_companion":
          setReceived({ key: receiveKey, address: null });
          return;
        case "refused":
          console.warn(
            `[Trustware SDK] ${result.walletName} did not share its address for the receive field: ${result.message}`
          );
          setReceived({ key: receiveKey, address: null });
          return;
      }
    });
    return () => {
      cancelled = true;
    };
  }, [receiveKey]);

  return {
    sender: senderState(switchKey, companion?.wallet.meta.name, settled),
    retrySenderSwitch,
    receiveAddress:
      received && received.key === receiveKey ? received.address : null,
  };
}

function senderState(
  switchKey: string | null,
  walletName: string | undefined,
  settled: { key: string; result: CompanionSwitch } | null
): CompanionSender {
  if (!switchKey || !walletName) return { kind: "not_needed" };
  if (settled?.key !== switchKey) return { kind: "switching", walletName };
  const { result } = settled;
  switch (result.kind) {
    case "switched":
      // The connected wallet changes with the switch, and so does the key;
      // this render is the one before that reaches here.
      return { kind: "switching", walletName };
    case "no_companion":
      return {
        kind: "refused",
        walletName,
        message: `${walletName} is no longer available in this browser.`,
      };
    case "refused":
      return {
        kind: "refused",
        walletName: result.walletName,
        message: result.message,
      };
    case "superseded":
      // Reached only when the same connection came back with the same key.
      return {
        kind: "refused",
        walletName: result.walletName,
        message: `The connected wallet changed while ${result.walletName} was connecting.`,
      };
  }
}
