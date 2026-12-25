import { formatTrace, getTraceInfo, mountTraceInfo } from "../core/index.js";
import type {
  CloudflareTraceOptions,
  MountTraceOptions,
  TraceState,
} from "../core/index.js";

export type Subscriber<T> = (value: T) => void;
export type Unsubscriber = () => void;

export interface CloudflareTraceStore {
  subscribe: (run: Subscriber<TraceState>) => Unsubscriber;
  refresh: () => Promise<void>;
  updateOptions: (nextOptions: Partial<CloudflareTraceOptions>) => void;
}

/**
 * Svelte-compatible readable store (works in Svelte 3, 4, 5 & SvelteKit with zero dependency on `svelte`).
 * SSR-safe: only triggers network requests in browser environments when subscribed.
 */
export function createCloudflareTraceStore(
  initialOptions: CloudflareTraceOptions = {}
): CloudflareTraceStore {
  let options: CloudflareTraceOptions = { ...initialOptions };
  let state: TraceState = {
    data: null,
    formatted: "",
    loading: true,
    error: null,
  };

  const subscribers = new Set<Subscriber<TraceState>>();
  let controller: AbortController | null = null;
  let hasFetched = false;

  const notify = () => {
    for (const run of subscribers) {
      run(state);
    }
  };

  const setState = (next: TraceState) => {
    state = next;
    notify();
  };

  const load = async (forceRefresh: boolean): Promise<void> => {
    if (typeof window === "undefined" && !options.fetch) {
      return;
    }

    controller?.abort();
    controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const currentController = controller;
    hasFetched = true;

    setState({
      ...state,
      loading: true,
      error: null,
    });

    try {
      const data = await getTraceInfo({
        ...options,
        cache: forceRefresh ? false : options.cache,
        signal: currentController?.signal,
      });

      if (currentController?.signal.aborted) return;

      setState({
        data,
        formatted: formatTrace(data, options),
        loading: false,
        error: null,
      });
    } catch (err: unknown) {
      if (currentController?.signal.aborted) return;
      const error = err instanceof Error ? err : new Error(String(err));
      setState({
        ...state,
        loading: false,
        error,
      });
    }
  };

  const subscribe = (run: Subscriber<TraceState>): Unsubscriber => {
    subscribers.add(run);
    run(state);

    if (subscribers.size === 1 && !hasFetched) {
      void load(false);
    }

    return () => {
      subscribers.delete(run);
      if (subscribers.size === 0 && state.loading) {
        controller?.abort();
        controller = null;
        hasFetched = false;
      }
    };
  };

  const refresh = () => load(true);

  const updateOptions = (nextOptions: Partial<CloudflareTraceOptions>) => {
    const fetchChanged =
      nextOptions.traceUrl !== undefined ||
      nextOptions.iataMode !== undefined ||
      nextOptions.iataApiBaseUrl !== undefined ||
      nextOptions.iataMap !== undefined ||
      nextOptions.locale !== undefined ||
      nextOptions.unknownIataText !== undefined ||
      nextOptions.fetch !== undefined;

    options = { ...options, ...nextOptions };

    if (!fetchChanged && state.data) {
      setState({
        ...state,
        formatted: formatTrace(state.data, options),
      });
      return;
    }

    if (subscribers.size > 0) {
      void load(false);
    }
  };

  return { subscribe, refresh, updateOptions };
}

export interface SvelteActionReturn<P> {
  update?: (parameter: P) => void;
  destroy?: () => void;
}

/**
 * Svelte action (`use:cloudflareTrace={options}`) compatible with Svelte 3, 4, and 5.
 *
 * Example:
 * ```svelte
 * <span use:cloudflareTrace={{ hideIp: true }}>Loading...</span>
 * ```
 */
export function cloudflareTrace(
  node: HTMLElement,
  options: MountTraceOptions = {}
): SvelteActionReturn<MountTraceOptions> {
  let cleanup = mountTraceInfo(node, options);

  return {
    update(nextOptions: MountTraceOptions = {}) {
      cleanup();
      cleanup = mountTraceInfo(node, nextOptions);
    },
    destroy() {
      cleanup();
    },
  };
}
