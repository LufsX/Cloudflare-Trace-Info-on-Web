import {
  computed,
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  unref,
  watch,
  type App,
  type ComputedRef,
  type Plugin,
  type PropType,
  type Ref,
  type ShallowRef,
} from "vue";
import { formatTrace, getTraceInfo } from "../core/index.js";
import type {
  CloudflareTraceData,
  CloudflareTraceOptions,
  IataDictionary,
  IataMode,
  TraceLanguageOption,
  TraceResult,
} from "../core/index.js";

export type MaybeRefOrGetter<T> = T | Ref<T> | (() => T);

function resolveMaybeRef<T>(value: MaybeRefOrGetter<T>): T {
  return typeof value === "function" ? (value as () => T)() : unref(value);
}

export interface UseCloudflareTraceOptions extends CloudflareTraceOptions {
  /** Whether to automatically fetch trace info on mount. Defaults to `true`. */
  enabled?: boolean;
  /** Callback fired when trace info finishes loading. */
  onLoad?: (result: TraceResult) => void;
  /** Callback fired when loading trace info fails. */
  onError?: (error: Error) => void;
}

export interface UseCloudflareTraceReturn {
  data: ShallowRef<CloudflareTraceData | null>;
  formatted: ComputedRef<string>;
  loading: Ref<boolean>;
  error: ShallowRef<Error | null>;
  refresh: () => Promise<void>;
}

/**
 * Vue 3 / Nuxt 3 composable for fetching and formatting Cloudflare trace info.
 * SSR-safe: defers fetching until client mount so SSR hydration never mismatches.
 */
export function useCloudflareTrace(
  options: MaybeRefOrGetter<UseCloudflareTraceOptions> = {}
): UseCloudflareTraceReturn {
  const data = shallowRef<CloudflareTraceData | null>(null);
  const loading = ref<boolean>(resolveMaybeRef(options).enabled !== false);
  const error = shallowRef<Error | null>(null);

  let controller: AbortController | null = null;
  let mounted = false;

  const formatted = computed(() => {
    if (!data.value) return "";
    const opts = resolveMaybeRef(options);
    return formatTrace(data.value, {
      hideIp: opts.hideIp,
      hideLoc: opts.hideLoc,
      template: opts.template,
      separator: opts.separator,
    });
  });

  const load = async (forceRefresh: boolean): Promise<void> => {
    const opts = resolveMaybeRef(options);
    if (opts.enabled === false) {
      loading.value = false;
      return;
    }

    controller?.abort();
    controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const currentController = controller;

    loading.value = true;
    error.value = null;

    try {
      const resultData = await getTraceInfo({
        traceUrl: opts.traceUrl,
        iataMode: opts.iataMode,
        iataApiBaseUrl: opts.iataApiBaseUrl,
        iataMap: opts.iataMap,
        locale: opts.locale,
        unknownIataText: opts.unknownIataText,
        cache: forceRefresh ? false : opts.cache,
        fetch: opts.fetch,
        timeout: opts.timeout,
        signal: currentController?.signal,
      });

      if (currentController?.signal.aborted) return;

      data.value = resultData;
      loading.value = false;
      error.value = null;
      const formattedText = formatTrace(resultData, {
        hideIp: opts.hideIp,
        hideLoc: opts.hideLoc,
        template: opts.template,
        separator: opts.separator,
      });
      opts.onLoad?.({ data: resultData, formatted: formattedText });
    } catch (err: unknown) {
      if (currentController?.signal.aborted) return;
      const normalized = err instanceof Error ? err : new Error(String(err));
      error.value = normalized;
      loading.value = false;
      opts.onError?.(normalized);
    }
  };

  const refresh = () => load(true);

  onMounted(() => {
    mounted = true;
    void load(false);
  });

  watch(
    () => {
      const opts = resolveMaybeRef(options);
      return [
        opts.enabled,
        opts.traceUrl,
        opts.iataMode,
        opts.iataApiBaseUrl,
        opts.iataMap,
        opts.locale,
        opts.unknownIataText,
        opts.cache,
        opts.fetch,
        opts.timeout,
      ] as const;
    },
    () => {
      if (mounted) {
        void load(false);
      }
    }
  );

  onBeforeUnmount(() => {
    mounted = false;
    controller?.abort();
    controller = null;
  });

  return { data, formatted, loading, error, refresh };
}

/**
 * Ready-to-use Vue 3 component for displaying Cloudflare trace info.
 */
export const CloudflareTraceInfo = defineComponent({
  name: "CloudflareTraceInfo",
  props: {
    tag: {
      type: String,
      default: "span",
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    hideIp: {
      type: Boolean,
      default: false,
    },
    hideLoc: {
      type: Boolean,
      default: false,
    },
    template: {
      type: String,
      default: undefined,
    },
    separator: {
      type: String,
      default: undefined,
    },
    locale: {
      type: String as PropType<TraceLanguageOption>,
      default: "auto",
    },
    traceUrl: {
      type: String,
      default: undefined,
    },
    iataMode: {
      type: [String, Function] as PropType<IataMode>,
      default: undefined,
    },
    iataApiBaseUrl: {
      type: String,
      default: undefined,
    },
    iataMap: {
      type: Object as PropType<IataDictionary>,
      default: undefined,
    },
    unknownIataText: {
      type: String,
      default: undefined,
    },
    cache: {
      type: Boolean,
      default: true,
    },
    timeout: {
      type: Number,
      default: undefined,
    },
    loadingText: {
      type: String,
      default: "",
    },
    errorText: {
      type: String,
      default: undefined,
    },
  },
  emits: {
    load: (_payload: TraceResult) => true,
    error: (_error: Error) => true,
  },
  setup(props, { slots, emit }) {
    const { data, formatted, loading, error, refresh } = useCloudflareTrace(() => ({
      enabled: props.enabled,
      hideIp: props.hideIp,
      hideLoc: props.hideLoc,
      template: props.template,
      separator: props.separator,
      locale: props.locale,
      traceUrl: props.traceUrl,
      iataMode: props.iataMode,
      iataApiBaseUrl: props.iataApiBaseUrl,
      iataMap: props.iataMap,
      unknownIataText: props.unknownIataText,
      cache: props.cache,
      timeout: props.timeout,
      onLoad: (result) => emit("load", result),
      onError: (err) => emit("error", err),
    }));

    return () => {
      const stateAttr = loading.value ? "loading" : error.value ? "error" : "loaded";
      const slotProps = {
        data: data.value,
        formatted: formatted.value,
        loading: loading.value,
        error: error.value,
        refresh,
      };

      let children;
      if (loading.value) {
        children = slots.loading ? slots.loading(slotProps) : props.loadingText;
      } else if (error.value) {
        children = slots.error
          ? slots.error(slotProps)
          : (props.errorText ?? props.loadingText);
      } else {
        children = slots.default ? slots.default(slotProps) : formatted.value;
      }

      return h(
        props.tag,
        {
          "data-trace-state": stateAttr,
        },
        children
      );
    };
  },
});

export interface CloudflareTracePluginOptions {
  /** Custom global component name. Defaults to `"CloudflareTraceInfo"`. */
  name?: string;
}

/**
 * Vue 3 plugin that globally registers `<CloudflareTraceInfo />`.
 */
export const CloudflareTracePlugin: Plugin<[CloudflareTracePluginOptions?]> = {
  install(app: App, options?: CloudflareTracePluginOptions) {
    app.component(options?.name ?? "CloudflareTraceInfo", CloudflareTraceInfo);
  },
};
