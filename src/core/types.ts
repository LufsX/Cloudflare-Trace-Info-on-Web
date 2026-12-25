export type TraceLocale = "zh" | "en";

export type TraceLanguageOption = "auto" | TraceLocale | (string & {});

export type IataLocaleMap = Record<string, string>;

export interface IataDictionary {
  zh: IataLocaleMap;
  en: IataLocaleMap;
}

export interface CloudflareTraceRaw {
  fl?: string;
  h?: string;
  ip?: string;
  ts?: string;
  visit_scheme?: string;
  uag?: string;
  colo?: string;
  sliver?: string;
  http?: string;
  loc?: string;
  tls?: string;
  sni?: string;
  warp?: string;
  gateway?: string;
  rbi?: string;
  kex?: string;
  [key: string]: string | undefined;
}

export interface CloudflareTraceData extends CloudflareTraceRaw {
  /** Resolved IATA region name (e.g. "英国伦敦" or "London, United Kingdom") */
  iata: string;
  /** Normalized IATA code extracted from `colo` (e.g. "SJC" from "SJC-PIG", or "LOCAL") */
  iataCode: string;
  /** Effective locale used to resolve IATA info */
  locale: TraceLocale;
}

export interface IataResolverContext {
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
  iataApiBaseUrl: string;
  timeout: number;
  unknownIataText: string;
}

export type IataResolver = (
  colo: string,
  locale: TraceLocale,
  context: IataResolverContext
) => string | Promise<string>;

export type IataMode = "online" | "offline" | IataResolver;

export interface TraceFetchOptions {
  /** Endpoint URL to fetch Cloudflare trace text. Defaults to "/cdn-cgi/trace". */
  traceUrl?: string;
  /**
   * How to resolve IATA region names:
   * - `"online"` (default): fetches from `iataApiBaseUrl` (keeps bundle tiny)
   * - `"offline"`: uses `iataMap` or globally registered dictionary from `cloudflare-trace-info-on-web/iata`
   * - custom function: `(colo, locale, ctx) => string | Promise<string>`
   */
  iataMode?: IataMode;
  /** Base URL for online IATA API. Defaults to "https://iata.isteed.cc". */
  iataApiBaseUrl?: string;
  /** Offline IATA dictionary (from `cloudflare-trace-info-on-web/iata` or custom). */
  iataMap?: IataDictionary;
  /** Display language for IATA lookup. Defaults to `"auto"` (detects browser language). */
  locale?: TraceLanguageOption;
  /** Fallback text when IATA location cannot be resolved. */
  unknownIataText?: string;
  /** Enable in-memory response caching and in-flight deduplication. Defaults to `true`. */
  cache?: boolean;
  /** Custom fetch implementation (useful for SSR, proxies, or tests). */
  fetch?: typeof globalThis.fetch;
  /** Optional AbortSignal to cancel in-flight requests. */
  signal?: AbortSignal;
  /** Request timeout in milliseconds. Defaults to `8000`. Set to `0` to disable. */
  timeout?: number;
}

export interface FormatTraceOptions {
  /** Hide IP address in default output. */
  hideIp?: boolean;
  /** Hide location/country code in default output. */
  hideLoc?: boolean;
  /**
   * Custom template string supporting `${ip}`, `${loc}`, `${colo}`, `${iata}`, `${tls}`, `${ts}`, etc.
   * When non-empty, `hideIp` and `hideLoc` are ignored (consistent with legacy `data-template` behavior).
   */
  template?: string;
  /** Separator used in default formatted output. Defaults to `" · "`. */
  separator?: string;
}

export type CloudflareTraceOptions = TraceFetchOptions & FormatTraceOptions;

export interface TraceResult {
  data: CloudflareTraceData;
  formatted: string;
}

export interface TraceState {
  data: CloudflareTraceData | null;
  formatted: string;
  loading: boolean;
  error: Error | null;
}

export interface MountTraceOptions extends CloudflareTraceOptions {
  /** Fallback text displayed while loading if the element has no initial text. */
  loadingText?: string;
  /** Fallback text displayed on error. If omitted, preserves the element's previous content. */
  errorText?: string;
  /** Render formatted output via `innerHTML` instead of `textContent`. Defaults to `false`. */
  allowHtml?: boolean;
  /** Callback fired when trace info finishes loading. */
  onLoad?: (result: TraceResult) => void;
  /** Callback fired when loading trace info fails. */
  onError?: (error: Error) => void;
}

export interface RenderTraceElementsOptions extends MountTraceOptions {
  /** Root node to query elements within. Defaults to `document`. */
  root?: ParentNode;
  /** CSS selector to match target elements. Defaults to `".cloudflare-trace-info"`. */
  selector?: string;
}
