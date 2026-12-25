import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  untrack,
  type Accessor,
} from "solid-js";
import { formatTrace, getTraceInfo } from "../core/index.js";
import type {
  CloudflareTraceData,
  CloudflareTraceOptions,
  TraceResult,
} from "../core/index.js";

export interface UseSolidCloudflareTraceOptions extends CloudflareTraceOptions {
  /** Whether to automatically fetch trace info. Defaults to `true`. */
  enabled?: boolean;
  /** Callback fired when trace info finishes loading. */
  onLoad?: (result: TraceResult) => void;
  /** Callback fired when loading trace info fails. */
  onError?: (error: Error) => void;
}

export interface CreateCloudflareTraceReturn {
  data: Accessor<CloudflareTraceData | null>;
  formatted: Accessor<string>;
  loading: Accessor<boolean>;
  error: Accessor<Error | null>;
  refresh: () => void;
}

/**
 * SolidJS reactive primitive to fetch and format Cloudflare `/cdn-cgi/trace` info.
 * Accepts either a plain options object or a reactive accessor `() => options`.
 */
export function createCloudflareTrace(
  options:
    | Accessor<UseSolidCloudflareTraceOptions>
    | UseSolidCloudflareTraceOptions = {}
): CreateCloudflareTraceReturn {
  const resolveOptions = (): UseSolidCloudflareTraceOptions =>
    typeof options === "function" ? options() : options;

  const [data, setData] = createSignal<CloudflareTraceData | null>(null);
  const [loading, setLoading] = createSignal<boolean>(
    untrack(() => resolveOptions().enabled !== false)
  );
  const [error, setError] = createSignal<Error | null>(null);
  const [refreshTick, setRefreshTick] = createSignal<number>(0);

  const formatted = createMemo(() => {
    const currentData = data();
    if (!currentData) return "";
    const opts = resolveOptions();
    return formatTrace(currentData, {
      hideIp: opts.hideIp,
      hideLoc: opts.hideLoc,
      template: opts.template,
      separator: opts.separator,
    });
  });

  const fetchParams = createMemo(
    () => {
      const opts = resolveOptions();
      return [
        opts.enabled !== false,
        opts.traceUrl,
        opts.iataMode,
        opts.iataApiBaseUrl,
        opts.iataMap,
        opts.locale,
        opts.unknownIataText,
        opts.cache,
        opts.fetch,
        opts.timeout,
        refreshTick(),
      ] as const;
    },
    undefined,
    {
      equals: (prev, next) =>
        prev.length === next.length && prev.every((value, idx) => Object.is(value, next[idx])),
    }
  );

  const refresh = () => {
    setRefreshTick((tick) => tick + 1);
  };

  createEffect(() => {
    const [
      enabled,
      traceUrl,
      iataMode,
      iataApiBaseUrl,
      iataMap,
      locale,
      unknownIataText,
      cache,
      fetchImpl,
      timeout,
      tick,
    ] = fetchParams();

    if (!enabled) {
      setLoading(false);
      return;
    }

    if (typeof window === "undefined" && !fetchImpl) {
      return;
    }

    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : undefined;
    let active = true;

    setLoading(true);
    setError(null);

    getTraceInfo({
      traceUrl,
      iataMode,
      iataApiBaseUrl,
      iataMap,
      locale,
      unknownIataText,
      cache: tick > 0 ? false : cache,
      fetch: fetchImpl,
      timeout,
      signal: controller?.signal,
    })
      .then((resultData) => {
        if (!active) return;
        setData(() => resultData);
        setLoading(false);
        setError(null);
        const latestOpts = untrack(resolveOptions);
        latestOpts.onLoad?.({
          data: resultData,
          formatted: formatTrace(resultData, {
            hideIp: latestOpts.hideIp,
            hideLoc: latestOpts.hideLoc,
            template: latestOpts.template,
            separator: latestOpts.separator,
          }),
        });
      })
      .catch((err: unknown) => {
        if (!active) return;
        const normalized = err instanceof Error ? err : new Error(String(err));
        setError(() => normalized);
        setLoading(false);
        untrack(resolveOptions).onError?.(normalized);
      });

    onCleanup(() => {
      active = false;
      controller?.abort();
    });
  });

  return { data, formatted, loading, error, refresh };
}
