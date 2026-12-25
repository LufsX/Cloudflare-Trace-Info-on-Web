import type { IataDictionary } from "./types.js";

const REGISTRY_KEY = Symbol.for("cloudflare-trace-info-on-web.offline-iata");

interface GlobalWithRegistry {
  [REGISTRY_KEY]?: IataDictionary | null;
}

function getGlobalStore(): GlobalWithRegistry {
  return globalThis as unknown as GlobalWithRegistry;
}

/**
 * Register a global offline IATA dictionary so that `iataMode: "offline"` works
 * across all entrypoints (Core, React, Vue, Svelte, Solid, Web Component)
 * without passing `iataMap` to every call or component.
 */
export function registerOfflineIata(dictionary: IataDictionary): void {
  getGlobalStore()[REGISTRY_KEY] = dictionary;
}

/**
 * Get the currently registered global offline IATA dictionary, if any.
 */
export function getRegisteredOfflineIata(): IataDictionary | null {
  return getGlobalStore()[REGISTRY_KEY] ?? null;
}

/**
 * Clear the globally registered offline IATA dictionary (primarily for testing).
 */
export function clearRegisteredOfflineIata(): void {
  getGlobalStore()[REGISTRY_KEY] = null;
}
