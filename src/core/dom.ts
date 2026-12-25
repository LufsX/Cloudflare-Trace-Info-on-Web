import { getFormattedTrace } from "./fetch.js";
import type {
  IataMode,
  MountTraceOptions,
  RenderTraceElementsOptions,
} from "./types.js";

function readElementOptions(
  element: Element,
  overrides: MountTraceOptions = {}
): MountTraceOptions {
  const attrHideIp = element.hasAttribute("data-hide-ip");
  const attrHideLoc = element.hasAttribute("data-hide-loc");
  const attrTemplate = element.getAttribute("data-template") ?? undefined;
  const attrLocale = element.getAttribute("data-locale") ?? undefined;
  const attrTraceUrl = element.getAttribute("data-trace-url") ?? undefined;
  const attrIataMode = element.getAttribute("data-iata-mode") as IataMode | null;
  const attrIataApi = element.getAttribute("data-iata-api-base-url") ?? undefined;
  const attrSeparator = element.getAttribute("data-separator") ?? undefined;

  return {
    ...overrides,
    hideIp: overrides.hideIp ?? attrHideIp,
    hideLoc: overrides.hideLoc ?? attrHideLoc,
    template: overrides.template ?? attrTemplate,
    locale: overrides.locale ?? attrLocale,
    traceUrl: overrides.traceUrl ?? attrTraceUrl,
    iataMode: overrides.iataMode ?? attrIataMode ?? undefined,
    iataApiBaseUrl: overrides.iataApiBaseUrl ?? attrIataApi,
    separator: overrides.separator ?? attrSeparator,
  };
}

function writeElementContent(element: Element, content: string, allowHtml: boolean): void {
  if (allowHtml) {
    element.innerHTML = content;
  } else {
    element.textContent = content;
  }
}

/**
 * Mount Cloudflare trace info onto a single DOM element.
 * Reads legacy `data-hide-ip`, `data-hide-loc`, `data-template`, and optional `data-*` attributes.
 * Returns a cleanup function that cancels any pending request.
 */
export function mountTraceInfo(element: Element, options: MountTraceOptions = {}): () => void {
  const merged = readElementOptions(element, options);
  const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
  let cancelled = false;

  if (options.signal) {
    if (options.signal.aborted) {
      controller?.abort(options.signal.reason);
      cancelled = true;
    } else {
      options.signal.addEventListener(
        "abort",
        () => {
          cancelled = true;
          controller?.abort(options.signal?.reason);
        },
        { once: true }
      );
    }
  }

  if (merged.loadingText !== undefined && !element.textContent?.trim()) {
    element.textContent = merged.loadingText;
  }

  element.setAttribute("data-trace-state", "loading");

  if (!cancelled) {
    getFormattedTrace({
      ...merged,
      signal: controller?.signal ?? options.signal,
    })
      .then((result) => {
        if (cancelled) return;
        writeElementContent(element, result.formatted, merged.allowHtml === true);
        element.setAttribute("data-trace-state", "loaded");
        merged.onLoad?.(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        element.setAttribute("data-trace-state", "error");
        if (merged.errorText !== undefined) {
          element.textContent = merged.errorText;
        }
        merged.onError?.(error);
      });
  }

  return () => {
    cancelled = true;
    controller?.abort();
  };
}

/**
 * Find and populate all elements matching `selector` (default `".cloudflare-trace-info"`).
 * Shares cached requests across all matched elements.
 */
export async function renderTraceElements(
  options: RenderTraceElementsOptions = {}
): Promise<void> {
  if (typeof document === "undefined") return;

  const root = options.root ?? document;
  const selector = options.selector ?? ".cloudflare-trace-info";
  const elements = Array.from(root.querySelectorAll(selector));
  if (!elements.length) return;

  await Promise.all(
    elements.map(async (element) => {
      const merged = readElementOptions(element, options);
      element.setAttribute("data-trace-state", "loading");
      try {
        const result = await getFormattedTrace(merged);
        writeElementContent(element, result.formatted, merged.allowHtml === true);
        element.setAttribute("data-trace-state", "loaded");
        merged.onLoad?.(result);
      } catch (err: unknown) {
        const error = err instanceof Error ? err : new Error(String(err));
        element.setAttribute("data-trace-state", "error");
        if (merged.errorText !== undefined) {
          element.textContent = merged.errorText;
        }
        merged.onError?.(error);
      }
    })
  );
}

/**
 * Automatically run `renderTraceElements` once the DOM is ready (or immediately if already loaded).
 */
export function autoRenderTraceElements(options: RenderTraceElementsOptions = {}): void {
  if (typeof document === "undefined") return;

  const run = () => {
    void renderTraceElements(options);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true });
  } else {
    run();
  }
}
