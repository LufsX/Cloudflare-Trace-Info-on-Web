var CloudflareTraceInfo = (function (exports) {
  'use strict';

  // src/core/format.ts
  var DEFAULT_SEPARATOR = " · ";
  var TEMPLATE_TOKEN_RE = /\$\{([a-zA-Z0-9_]+)\}/g;
  function formatTrace(data, options = {}) {
    const { hideIp = false, hideLoc = false, template, separator = DEFAULT_SEPARATOR } = options;
    if (template && template.trim().length > 0) {
      return template.replace(TEMPLATE_TOKEN_RE, (_match, key) => {
        const value = data[key];
        return value !== void 0 ? String(value) : "";
      }).trim();
    }
    const coloPrefix = data.colo ? `[${data.colo}]` : "";
    const parts = [`${coloPrefix}${data.iata ?? ""}`];
    if (!hideIp && data.ip) {
      parts.push(data.ip);
    }
    if (!hideLoc && data.loc) {
      parts.push(data.loc);
    }
    return parts.join(separator).trim();
  }

  // src/core/iata-registry.ts
  var REGISTRY_KEY = /* @__PURE__ */ Symbol.for("cloudflare-trace-info-on-web.offline-iata");
  function getGlobalStore() {
    return globalThis;
  }
  function registerOfflineIata(dictionary) {
    getGlobalStore()[REGISTRY_KEY] = dictionary;
  }
  function getRegisteredOfflineIata() {
    return getGlobalStore()[REGISTRY_KEY] ?? null;
  }
  function clearRegisteredOfflineIata() {
    getGlobalStore()[REGISTRY_KEY] = null;
  }

  // src/core/locale.ts
  function resolveLocale(locale = "auto") {
    if (locale && locale !== "auto") {
      return locale.toLowerCase().includes("zh") ? "zh" : "en";
    }
    if (typeof navigator !== "undefined" && typeof navigator.language === "string") {
      return navigator.language.toLowerCase().includes("zh") ? "zh" : "en";
    }
    return "en";
  }
  function getUnknownIataText(locale, custom) {
    if (typeof custom === "string") return custom;
    return locale === "zh" ? "未知" : "Unknown";
  }

  // src/core/parse.ts
  function parseTrace(rawText) {
    const result = {};
    if (!rawText) return result;
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex <= 0) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim();
      if (key) {
        result[key] = value;
      }
    }
    return result;
  }
  function extractIataCode(colo) {
    if (!colo) return "";
    const normalized = colo.trim().toUpperCase();
    if (!normalized) return "";
    if (normalized === "LOCAL") return "LOCAL";
    const dashIndex = normalized.indexOf("-");
    const base = dashIndex > 0 ? normalized.slice(0, dashIndex) : normalized;
    return base.slice(0, 3);
  }

  // src/core/fetch.ts
  var DEFAULT_TRACE_URL = "/cdn-cgi/trace";
  var DEFAULT_IATA_API_BASE_URL = "https://iata.isteed.cc";
  var DEFAULT_TIMEOUT_MS = 8e3;
  var CACHE_KEY = /* @__PURE__ */ Symbol.for("cloudflare-trace-info-on-web.cache");
  function getSharedCache() {
    const store = globalThis;
    if (!store[CACHE_KEY]) {
      store[CACHE_KEY] = {
        rawTrace: /* @__PURE__ */ new Map(),
        iata: /* @__PURE__ */ new Map()
      };
    }
    return store[CACHE_KEY];
  }
  var rawTraceCache = getSharedCache().rawTrace;
  var iataCache = getSharedCache().iata;
  function getFetchImpl(customFetch) {
    const fn = customFetch ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new Error(
        "cloudflare-trace-info-on-web: global `fetch` is unavailable. Pass a custom `fetch` option."
      );
    }
    return fn;
  }
  function createTimedSignal(userSignal, timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (!timeoutMs || timeoutMs <= 0) {
      return { signal: userSignal, cleanup: () => {
      } };
    }
    if (typeof AbortController === "undefined") {
      return { signal: userSignal, cleanup: () => {
      } };
    }
    const controller = new AbortController();
    const onUserAbort = () => {
      controller.abort(userSignal?.reason);
    };
    if (userSignal) {
      if (userSignal.aborted) {
        controller.abort(userSignal.reason);
        return { signal: controller.signal, cleanup: () => {
        } };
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
      }
    };
  }
  function clearTraceCache() {
    rawTraceCache.clear();
    iataCache.clear();
  }
  async function fetchTraceRaw(options = {}) {
    const traceUrl = options.traceUrl ?? DEFAULT_TRACE_URL;
    const useCache = options.cache !== false && !options.fetch;
    if (useCache) {
      const cached = rawTraceCache.get(traceUrl);
      if (cached) return cached;
    }
    const doFetch = async () => {
      const fetchFn = getFetchImpl(options.fetch);
      const { signal, cleanup } = createTimedSignal(options.signal, options.timeout);
      try {
        const response = await fetchFn(traceUrl, signal ? { signal } : void 0);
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
  function lookupFromDictionary(dictionary, colo, locale) {
    const table = dictionary[locale];
    const normalized = colo.trim().toUpperCase();
    const code = extractIataCode(normalized);
    return table[normalized] ?? (code ? table[code] : void 0);
  }
  async function resolveIata(colo, options = {}) {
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
          unknownIataText: unknownText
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
            '[cloudflare-trace-info-on-web] `iataMode: "offline"` requires an IATA dictionary. Call `enableOfflineIata()` from "cloudflare-trace-info-on-web/iata" or pass `iataMap`.'
          );
        }
        return unknownText;
      }
      return lookupFromDictionary(dict, colo, locale) ?? unknownText;
    }
    const useCache = options.cache !== false && !options.fetch;
    const cacheKey = `${baseUrl}|${locale}|${code}`;
    if (useCache) {
      const cached = iataCache.get(cacheKey);
      if (cached) return cached;
    }
    const doFetchIata = async () => {
      const fetchFn = getFetchImpl(options.fetch);
      const { signal, cleanup } = createTimedSignal(options.signal, timeout);
      try {
        const url = `${baseUrl}/${encodeURIComponent(locale)}/${encodeURIComponent(code)}`;
        const response = await fetchFn(url, signal ? { signal } : void 0);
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
  async function getTraceInfo(options = {}) {
    const locale = resolveLocale(options.locale);
    const raw = await fetchTraceRaw(options);
    const colo = raw.colo ?? "";
    const iataCode = extractIataCode(colo);
    const iata = await resolveIata(colo, { ...options, locale });
    return {
      ...raw,
      iata,
      iataCode,
      locale
    };
  }
  async function getFormattedTrace(options = {}) {
    const data = await getTraceInfo(options);
    const formatted = formatTrace(data, options);
    return { data, formatted };
  }

  // src/core/dom.ts
  function readElementOptions(element, overrides = {}) {
    const attrHideIp = element.hasAttribute("data-hide-ip");
    const attrHideLoc = element.hasAttribute("data-hide-loc");
    const attrTemplate = element.getAttribute("data-template") ?? void 0;
    const attrLocale = element.getAttribute("data-locale") ?? void 0;
    const attrTraceUrl = element.getAttribute("data-trace-url") ?? void 0;
    const attrIataMode = element.getAttribute("data-iata-mode");
    const attrIataApi = element.getAttribute("data-iata-api-base-url") ?? void 0;
    const attrSeparator = element.getAttribute("data-separator") ?? void 0;
    return {
      ...overrides,
      hideIp: overrides.hideIp ?? attrHideIp,
      hideLoc: overrides.hideLoc ?? attrHideLoc,
      template: overrides.template ?? attrTemplate,
      locale: overrides.locale ?? attrLocale,
      traceUrl: overrides.traceUrl ?? attrTraceUrl,
      iataMode: overrides.iataMode ?? attrIataMode ?? void 0,
      iataApiBaseUrl: overrides.iataApiBaseUrl ?? attrIataApi,
      separator: overrides.separator ?? attrSeparator
    };
  }
  function writeElementContent(element, content, allowHtml) {
    if (allowHtml) {
      element.innerHTML = content;
    } else {
      element.textContent = content;
    }
  }
  function mountTraceInfo(element, options = {}) {
    const merged = readElementOptions(element, options);
    const controller = typeof AbortController !== "undefined" ? new AbortController() : void 0;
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
    if (merged.loadingText !== void 0 && !element.textContent?.trim()) {
      element.textContent = merged.loadingText;
    }
    element.setAttribute("data-trace-state", "loading");
    if (!cancelled) {
      getFormattedTrace({
        ...merged,
        signal: controller?.signal ?? options.signal
      }).then((result) => {
        if (cancelled) return;
        writeElementContent(element, result.formatted, merged.allowHtml === true);
        element.setAttribute("data-trace-state", "loaded");
        merged.onLoad?.(result);
      }).catch((err) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        element.setAttribute("data-trace-state", "error");
        if (merged.errorText !== void 0) {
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
  async function renderTraceElements(options = {}) {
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
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          element.setAttribute("data-trace-state", "error");
          if (merged.errorText !== void 0) {
            element.textContent = merged.errorText;
          }
          merged.onError?.(error);
        }
      })
    );
  }
  function autoRenderTraceElements(options = {}) {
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

  // src/cdn/cftiwo.ts
  autoRenderTraceElements({ iataMode: "online", allowHtml: true });

  exports.DEFAULT_IATA_API_BASE_URL = DEFAULT_IATA_API_BASE_URL;
  exports.DEFAULT_TIMEOUT_MS = DEFAULT_TIMEOUT_MS;
  exports.DEFAULT_TRACE_URL = DEFAULT_TRACE_URL;
  exports.autoRenderTraceElements = autoRenderTraceElements;
  exports.clearRegisteredOfflineIata = clearRegisteredOfflineIata;
  exports.clearTraceCache = clearTraceCache;
  exports.extractIataCode = extractIataCode;
  exports.fetchTraceRaw = fetchTraceRaw;
  exports.formatTrace = formatTrace;
  exports.getFormattedTrace = getFormattedTrace;
  exports.getRegisteredOfflineIata = getRegisteredOfflineIata;
  exports.getTraceInfo = getTraceInfo;
  exports.getUnknownIataText = getUnknownIataText;
  exports.mountTraceInfo = mountTraceInfo;
  exports.parseTrace = parseTrace;
  exports.registerOfflineIata = registerOfflineIata;
  exports.renderTraceElements = renderTraceElements;
  exports.resolveIata = resolveIata;
  exports.resolveLocale = resolveLocale;

  return exports;

})({});
