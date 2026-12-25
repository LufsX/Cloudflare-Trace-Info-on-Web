import { formatTrace } from "./format.js";
import { getRegisteredOfflineIata } from "./iata-registry.js";
import { getUnknownIataText, resolveLocale } from "./locale.js";
import { extractIataCode, parseTrace } from "./parse.js";
import type {
  CloudflareTraceData,
  CloudflareTraceOptions,
  CloudflareTraceRaw,
  IataDictionary,
  TraceFetchOptions,
  TraceLocale,
  TraceResult,
} from "./types.js";

export const DEFAULT_TRACE_URL = "/cdn-cgi/trace";
export const DEFAULT_IATA_API_BASE_URL = "https://iata.isteed.cc";
export const DEFAULT_TIMEOUT_MS = 8000;

const CACHE_KEY = Symbol.for("cloudflare-trace-info-on-web.cache");

interface SharedCache {
  rawTrace: Map<string, Promise<CloudflareTraceRaw>>;
  iata: Map<string, Promise<string>>;
}

function getSharedCache(): SharedCache {
  const store = globalThis as unknown as { [CACHE_KEY]?: SharedCache };
  if (!store[CACHE_KEY]) {
    store[CACHE_KEY] = {
      rawTrace: new Map<string, Promise<CloudflareTraceRaw>>(),
      iata: new Map<string, Promise<string>>(),
    };
  }
  return store[CACHE_KEY];
}

const rawTraceCache = getSharedCache().rawTrace;
const iataCache = getSharedCache().iata;

function getFetchImpl(customFetch?: typeof globalThis.fetch): typeof globalThis.fetch {
  const fn = customFetch ?? globalThis.fetch;
  if (typeof fn !== "function") {
    throw new Error(
      "cloudflare-trace-info-on-web: global `fetch` is unavailable. Pass a custom `fetch` option."
    );
  }
  return fn;
}

function createTimedSignal(
  userSignal?: AbortSignal,
  timeoutMs: number = DEFAULT_TIMEOUT_MS
): { signal?: AbortSignal; cleanup: () => void } {
  if (!timeoutMs || timeoutMs <= 0) {
    return { signal: userSignal, cleanup: () => {} };
  }

  if (typeof AbortController === "undefined") {
    return { signal: userSignal, cleanup: () => {} };
  }

  const controller = new AbortController();
  const onUserAbort = () => {
    controller.abort(userSignal?.reason);
  };

  if (userSignal) {
    if (userSignal.aborted) {
      controller.abort(userSignal.reason);
      return { signal: controller.signal, cleanup: () => {} };
    }
    userSignal.addEventListener("abort", onUserAbort, { once: true });
  }

  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (userSignal) {
        userSignal.removeEventListener("abort", onUserAbort);
      }
    },
  };
}

/**
 * Clear in-memory trace and IATA caches.
 */
export function clearTraceCache(): void {
  rawTraceCache.clear();
  iataCache.clear();
}

/**
 * Fetch and parse raw trace fields from Cloudflare's `/cdn-cgi/trace` endpoint.
 */
export async function fetchTraceRaw(
  options: Pick<TraceFetchOptions, "traceUrl" | "cache" | "fetch" | "signal" | "timeout"> = {}
): Promise<CloudflareTraceRaw> {
  const traceUrl = options.traceUrl ?? DEFAULT_TRACE_URL;
  const useCache = options.cache !== false && !options.fetch;

  if (useCache) {
    const cached = rawTraceCache.get(traceUrl);
    if (cached) return cached;
  }

  const doFetch = async (): Promise<CloudflareTraceRaw> => {
    const fetchFn = getFetchImpl(options.fetch);
    const { signal, cleanup } = createTimedSignal(options.signal, options.timeout);
    try {
      const response = await fetchFn(traceUrl, signal ? { signal } : undefined);
      if (!response.ok) {
        throw new Error(
          `Failed to fetch Cloudflare trace data from "${traceUrl}" (HTTP ${response.status})`
        );
      }
      const text = await response.text();
      return parseTrace(text);
    } finally {
      cleanup();
    }
  };

  const promise = doFetch();

  if (useCache) {
    rawTraceCache.set(traceUrl, promise);
    promise.catch(() => {
      if (rawTraceCache.get(traceUrl) === promise) {
        rawTraceCache.delete(traceUrl);
      }
    });
  }

  return promise;
}

function lookupFromDictionary(
  dictionary: IataDictionary,
  colo: string,
  locale: TraceLocale
): string | undefined {
  const table = dictionary[locale];
  const normalized = colo.trim().toUpperCase();
  const code = extractIataCode(normalized);
  return table[normalized] ?? (code ? table[code] : undefined);
}

/**
 * Resolve a Cloudflare `colo` code to a localized human-readable region name.
 */
export async function resolveIata(
  colo: string,
  options: Pick<
    TraceFetchOptions,
    | "iataMode"
    | "iataApiBaseUrl"
    | "iataMap"
    | "locale"
    | "unknownIataText"
    | "cache"
    | "fetch"
    | "signal"
    | "timeout"
  > = {}
): Promise<string> {
  const locale = resolveLocale(options.locale);
  const unknownText = getUnknownIataText(locale, options.unknownIataText);
  const code = extractIataCode(colo);

  if (!code) return unknownText;

  const mode = options.iataMode ?? "online";
  const baseUrl = (options.iataApiBaseUrl ?? DEFAULT_IATA_API_BASE_URL).replace(/\/+$/, "");
  const timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;

  if (typeof mode === "function") {
    try {
      const resolved = await mode(colo, locale, {
        signal: options.signal,
        fetch: options.fetch,
        iataApiBaseUrl: baseUrl,
        timeout,
        unknownIataText: unknownText,
      });
      return resolved || unknownText;
    } catch {
      return unknownText;
    }
  }

  if (mode === "offline") {
    const dict = options.iataMap ?? getRegisteredOfflineIata();
    if (!dict) {
      if (typeof console !== "undefined" && typeof console.warn === "function") {
        console.warn(
          '[cloudflare-trace-info-on-web] `iataMode: "offline"` requires an IATA dictionary. ' +
            'Call `enableOfflineIata()` from "cloudflare-trace-info-on-web/iata" or pass `iataMap`.'
        );
      }
      return unknownText;
    }
    return lookupFromDictionary(dict, colo, locale) ?? unknownText;
  }

  // Online mode
  const useCache = options.cache !== false && !options.fetch;
  const cacheKey = `${baseUrl}|${locale}|${code}`;

  if (useCache) {
    const cached = iataCache.get(cacheKey);
    if (cached) return cached;
  }

  const doFetchIata = async (): Promise<string> => {
    const fetchFn = getFetchImpl(options.fetch);
    const { signal, cleanup } = createTimedSignal(options.signal, timeout);
    try {
      const url = `${baseUrl}/${encodeURIComponent(locale)}/${encodeURIComponent(code)}`;
      const response = await fetchFn(url, signal ? { signal } : undefined);
      if (!response.ok) {
        return unknownText;
      }
      const text = (await response.text()).trim();
      return text || unknownText;
    } catch {
      return unknownText;
    } finally {
      cleanup();
    }
  };

  const promise = doFetchIata();

  if (useCache) {
    iataCache.set(cacheKey, promise);
    promise.catch(() => {
      if (iataCache.get(cacheKey) === promise) {
        iataCache.delete(cacheKey);
      }
    });
  }

  return promise;
}

/**
 * Fetch Cloudflare trace info and enrich it with localized IATA region information.
 */
export async function getTraceInfo(options: TraceFetchOptions = {}): Promise<CloudflareTraceData> {
  const locale = resolveLocale(options.locale);
  const raw = await fetchTraceRaw(options);
  const colo = raw.colo ?? "";
  const iataCode = extractIataCode(colo);
  const iata = await resolveIata(colo, { ...options, locale });

  return {
    ...raw,
    iata,
    iataCode,
    locale,
  };
}

/**
 * Fetch Cloudflare trace info and return both structured `data` and `formatted` display text.
 */
export async function getFormattedTrace(
  options: CloudflareTraceOptions = {}
): Promise<TraceResult> {
  const data = await getTraceInfo(options);
  const formatted = formatTrace(data, options);
  return { data, formatted };
}
