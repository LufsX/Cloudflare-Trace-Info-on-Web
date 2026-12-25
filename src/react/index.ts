import {
  createElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { formatTrace, getTraceInfo } from "../core/index.js";
import type {
  CloudflareTraceData,
  CloudflareTraceOptions,
  TraceResult,
  TraceState,
} from "../core/index.js";

export interface UseCloudflareTraceOptions extends CloudflareTraceOptions {
  /** Whether to automatically fetch trace info. Defaults to `true`. */
  enabled?: boolean;
  /** Callback fired when trace info finishes loading. */
  onLoad?: (result: TraceResult) => void;
  /** Callback fired when loading trace info fails. */
  onError?: (error: Error) => void;
}

export interface UseCloudflareTraceReturn extends TraceState {
  /** Re-fetch trace info, bypassing in-memory cache. */
  refresh: () => void;
}

/**
 * React hook to fetch and format Cloudflare `/cdn-cgi/trace` info.
 * SSR-safe (works in Next.js App Router, Remix, Astro, Vite, Preact compat).
 */
export function useCloudflareTrace(
  options: UseCloudflareTraceOptions = {}
): UseCloudflareTraceReturn {
  const {
    enabled = true,
    traceUrl,
    iataMode,
    iataApiBaseUrl,
    iataMap,
    locale,
    unknownIataText,
    cache,
    fetch: fetchImpl,
    timeout,
    hideIp,
    hideLoc,
    template,
    separator,
    onLoad,
    onError,
  } = options;

  const [data, setData] = useState<CloudflareTraceData | null>(null);
  const [loading, setLoading] = useState<boolean>(enabled);
  const [error, setError] = useState<Error | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const onLoadRef = useRef(onLoad);
  const onErrorRef = useRef(onError);
  const formatOptsRef = useRef({ hideIp, hideLoc, template, separator });

  onLoadRef.current = onLoad;
  onErrorRef.current = onError;
  formatOptsRef.current = { hideIp, hideLoc, template, separator };

  const refresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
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
      cache: refreshTick > 0 ? false : cache,
      fetch: fetchImpl,
      timeout,
      signal: controller?.signal,
    })
      .then((resultData) => {
        if (!active) return;
        setData(resultData);
        setLoading(false);
        setError(null);
        const formattedText = formatTrace(resultData, formatOptsRef.current);
        onLoadRef.current?.({ data: resultData, formatted: formattedText });
      })
      .catch((err: unknown) => {
        if (!active) return;
        const normalized = err instanceof Error ? err : new Error(String(err));
        setError(normalized);
        setLoading(false);
        onErrorRef.current?.(normalized);
      });

    return () => {
      active = false;
      controller?.abort();
    };
  }, [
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
    refreshTick,
  ]);

  const formatted = useMemo(() => {
    if (!data) return "";
    return formatTrace(data, { hideIp, hideLoc, template, separator });
  }, [data, hideIp, hideLoc, template, separator]);

  return { data, formatted, loading, error, refresh };
}

export interface CloudflareTraceInfoProps
  extends UseCloudflareTraceOptions,
    Omit<HTMLAttributes<HTMLElement>, "children" | "onLoad" | "onError"> {
  /** HTML element or custom component to render as wrapper. Defaults to `"span"`. */
  as?: ElementType;
  /** Content displayed while loading. */
  loading?: ReactNode;
  /** Alias for `loading` fallback content. */
  fallback?: ReactNode;
  /** Content or render function displayed on error. */
  errorFallback?: ReactNode | ((error: Error) => ReactNode);
  /**
   * Either static loading fallback content (`<CloudflareTraceInfo>Loading...</CloudflareTraceInfo>`)
   * or a render function receiving the full hook state.
   */
  children?: ReactNode | ((state: UseCloudflareTraceReturn) => ReactNode);
}

/**
 * Ready-to-use React component for displaying Cloudflare trace info.
 */
export function CloudflareTraceInfo(props: CloudflareTraceInfoProps): ReactNode {
  const {
    as: Component = "span",
    enabled,
    traceUrl,
    iataMode,
    iataApiBaseUrl,
    iataMap,
    locale,
    unknownIataText,
    cache,
    fetch: fetchImpl,
    timeout,
    hideIp,
    hideLoc,
    template,
    separator,
    onLoad,
    onError,
    loading: loadingNode,
    fallback,
    errorFallback,
    children,
    ...rest
  } = props;

  const state = useCloudflareTrace({
    enabled,
    traceUrl,
    iataMode,
    iataApiBaseUrl,
    iataMap,
    locale,
    unknownIataText,
    cache,
    fetch: fetchImpl,
    timeout,
    hideIp,
    hideLoc,
    template,
    separator,
    onLoad,
    onError,
  });

  if (typeof children === "function") {
    return children(state);
  }

  const stateAttr = state.loading ? "loading" : state.error ? "error" : "loaded";
  const pendingContent = loadingNode ?? fallback ?? children ?? null;

  let content: ReactNode;
  if (state.loading) {
    content = pendingContent;
  } else if (state.error) {
    if (typeof errorFallback === "function") {
      content = errorFallback(state.error);
    } else if (errorFallback !== undefined) {
      content = errorFallback;
    } else {
      content = pendingContent;
    }
  } else {
    content = state.formatted;
  }

  return createElement(
    Component,
    {
      ...rest,
      "data-trace-state": stateAttr,
    },
    content
  );
}
