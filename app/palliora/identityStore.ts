/**
 * Holds the currently connected wallet identity for this browser tab --
 * deliberately NOT persisted (unlike NextChat's other zustand stores):
 * a KeyringPair isn't serializable, and re-deriving on each reconnect
 * (rather than caching key material across reloads) is the same
 * intentional choice already made in wallet.ts -- nothing to persist
 * safely, and nothing that needs to be.
 */
import { create } from "zustand";
import type { DerivedIdentity } from "./wallet";

interface IdentityState {
  identity: DerivedIdentity | null;
  connecting: boolean;
  error: string | null;
  setIdentity: (identity: DerivedIdentity | null) => void;
  setConnecting: (connecting: boolean) => void;
  setError: (error: string | null) => void;
}

export const useIdentityStore = create<IdentityState>((set) => ({
  identity: null,
  connecting: false,
  error: null,
  setIdentity: (identity) => set({ identity }),
  setConnecting: (connecting) => set({ connecting }),
  setError: (error) => set({ error }),
}));

/** Plain (non-hook) accessor for non-component code, e.g. client/platforms/palliora.ts's chat(). */
export function getIdentity(): DerivedIdentity | null {
  return useIdentityStore.getState().identity;
}
