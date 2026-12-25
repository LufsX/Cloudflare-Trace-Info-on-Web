import { formatTrace, getTraceInfo } from "../core/index.js";
import type {
  CloudflareTraceData,
  IataDictionary,
  IataMode,
  TraceResult,
} from "../core/index.js";

const FETCH_ATTRIBUTES = new Set([
  "locale",
  "trace-url",
  "iata-mode",
  "iata-api-base-url",
  "unknown-iata-text",
]);

const FORMAT_ATTRIBUTES = new Set(["hide-ip", "hide-loc", "template", "separator"]);

const OBSERVED_ATTRIBUTES = [
  "hide-ip",
  "hide-loc",
  "template",
  "locale",
  "trace-url",
  "iata-mode",
  "iata-api-base-url",
  "separator",
  "fallback",
  "error-text",
  "unknown-iata-text",
] as const;

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== "undefined"
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

export class CloudflareTraceInfoElement extends BaseHTMLElement {
  static get observedAttributes(): readonly string[] {
    return OBSERVED_ATTRIBUTES;
  }

  private _data: CloudflareTraceData | null = null;
  private _formatted = "";
  private _loading = false;
  private _error: Error | null = null;
  private _initialContent: string | null = null;
  private _abortController: AbortController | null = null;
  private _iataMap?: IataDictionary;
  private _customIataMode?: IataMode;
  private _customFetch?: typeof globalThis.fetch;
  private _connected = false;

  get data(): CloudflareTraceData | null {
    return this._data;
  }

  get formatted(): string {
    return this._formatted;
  }

  get loading(): boolean {
    return this._loading;
  }

  get error(): Error | null {
    return this._error;
  }

  get iataMap(): IataDictionary | undefined {
    return this._iataMap;
  }

  set iataMap(value: IataDictionary | undefined) {
    this._iataMap = value;
    if (this._connected) {
      void this._load(false);
    }
  }

  get iataMode(): IataMode | undefined {
    return this._customIataMode ?? (this.getAttribute("iata-mode") as IataMode | null) ?? undefined;
  }

  set iataMode(value: IataMode | undefined) {
    this._customIataMode = value;
    if (this._connected) {
      void this._load(false);
    }
  }

  get customFetch(): typeof globalThis.fetch | undefined {
    return this._customFetch;
  }

  set customFetch(value: typeof globalThis.fetch | undefined) {
    this._customFetch = value;
    if (this._connected) {
      void this._load(false);
    }
  }

  connectedCallback(): void {
    this._connected = true;
    if (this._initialContent === null) {
      this._initialContent = this.textContent ?? "";
    }
    if (!this._initialContent.trim()) {
      const fallback = this.getAttribute("fallback");
      if (fallback) {
        this.textContent = fallback;
      }
    }
    void this._load(false);
  }

  disconnectedCallback(): void {
    this._connected = false;
    this._abortController?.abort();
    this._abortController = null;
  }

  attributeChangedCallback(
    name: string,
    oldValue: string | null,
    newValue: string | null
  ): void {
    if (!this._connected || oldValue === newValue) return;

    if (FORMAT_ATTRIBUTES.has(name) && this._data) {
      this._renderFormatted();
      return;
    }

    if (FETCH_ATTRIBUTES.has(name)) {
      void this._load(false);
    }
  }

  /**
   * Re-fetch Cloudflare trace info, bypassing in-memory cache.
   */
  refresh(): Promise<void> {
    return this._load(true);
  }

  private _getFormatOptions() {
    return {
      hideIp: this.hasAttribute("hide-ip"),
      hideLoc: this.hasAttribute("hide-loc"),
      template: this.getAttribute("template") ?? undefined,
      separator: this.getAttribute("separator") ?? undefined,
    };
  }

  private _renderFormatted(): void {
    if (!this._data) return;
    this._formatted = formatTrace(this._data, this._getFormatOptions());
    this.textContent = this._formatted;
  }

  private async _load(forceRefresh: boolean): Promise<void> {
    this._abortController?.abort();
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    this._abortController = controller;

    this._loading = true;
    this._error = null;
    this.setAttribute("data-trace-state", "loading");

    try {
      const data = await getTraceInfo({
        traceUrl: this.getAttribute("trace-url") ?? undefined,
        iataMode: this.iataMode,
        iataApiBaseUrl: this.getAttribute("iata-api-base-url") ?? undefined,
        iataMap: this._iataMap,
        locale: this.getAttribute("locale") ?? undefined,
        unknownIataText: this.getAttribute("unknown-iata-text") ?? undefined,
        cache: !forceRefresh,
        fetch: this._customFetch,
        signal: controller?.signal,
      });

      if (controller?.signal.aborted || !this._connected) return;

      this._data = data;
      this._loading = false;
      this._error = null;
      this._renderFormatted();
      this.setAttribute("data-trace-state", "loaded");

      if (typeof CustomEvent !== "undefined") {
        const detail: TraceResult = { data, formatted: this._formatted };
        this.dispatchEvent(
          new CustomEvent<TraceResult>("trace-load", {
            detail,
            bubbles: true,
            composed: true,
          })
        );
      }
    } catch (err: unknown) {
      if (controller?.signal.aborted || !this._connected) return;

      const error = err instanceof Error ? err : new Error(String(err));
      this._loading = false;
      this._error = error;
      this.setAttribute("data-trace-state", "error");

      const errorText = this.getAttribute("error-text");
      if (errorText !== null) {
        this.textContent = errorText;
      }

      if (typeof CustomEvent !== "undefined") {
        this.dispatchEvent(
          new CustomEvent<{ error: Error }>("trace-error", {
            detail: { error },
            bubbles: true,
            composed: true,
          })
        );
      }
    }
  }
}

export const DEFAULT_TAG_NAME = "cloudflare-trace-info";

/**
 * Register the `<cloudflare-trace-info>` Custom Element.
 * Safe to call multiple times or in SSR environments (no-op when `customElements` is absent).
 */
export function defineCloudflareTraceElement(tagName: string = DEFAULT_TAG_NAME): void {
  if (typeof customElements === "undefined") return;
  if (!customElements.get(tagName)) {
    customElements.define(tagName, CloudflareTraceInfoElement);
  }
}
