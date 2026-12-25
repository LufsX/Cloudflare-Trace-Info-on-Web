import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearRegisteredOfflineIata,
  clearTraceCache,
  extractIataCode,
  formatTrace,
  getFormattedTrace,
  getTraceInfo,
  mountTraceInfo,
  parseTrace,
  renderTraceElements,
  resolveLocale,
} from "../src/index.js";
import { enableOfflineIata, IATA_MAP } from "../src/iata/index.js";

const SAMPLE_TRACE = [
  "fl=504f27",
  "h=blog.isteed.cc",
  "ip=114.51.4.191",
  "ts=1734022257.000",
  "visit_scheme=https",
  "uag=Mozilla/5.0 (foo=bar; baz=1)",
  "colo=SJC-PIG",
  "http=http/3",
  "loc=CN",
  "tls=TLSv1.3",
].join("\n");

function createMockFetch(overrides?: {
  traceText?: string;
  traceStatus?: number;
  iataText?: string;
  iataStatus?: number;
}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/cdn-cgi/trace") || url.includes("/custom-trace")) {
      const status = overrides?.traceStatus ?? 200;
      return new Response(overrides?.traceText ?? SAMPLE_TRACE, { status });
    }
    if (url.includes("iata.isteed.cc")) {
      const status = overrides?.iataStatus ?? 200;
      const body =
        overrides?.iataText ??
        (url.includes("/zh/") ? "美国圣何塞" : "San Jose, United States");
      return new Response(body, { status });
    }
    return new Response("Not Found", { status: 404 });
  });
}

describe("core utilities", () => {
  beforeEach(() => {
    clearTraceCache();
    clearRegisteredOfflineIata();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses raw trace text including values containing '=' and CRLF", () => {
    const raw = parseTrace(SAMPLE_TRACE.replace(/\n/g, "\r\n") + "\r\n\r\n");
    expect(raw.ip).toBe("114.51.4.191");
    expect(raw.colo).toBe("SJC-PIG");
    expect(raw.loc).toBe("CN");
    expect(raw.uag).toBe("Mozilla/5.0 (foo=bar; baz=1)");
  });

  it("extracts IATA codes properly including suffixed colos and LOCAL", () => {
    expect(extractIataCode("LHR")).toBe("LHR");
    expect(extractIataCode("SJC-PIG")).toBe("SJC");
    expect(extractIataCode("local")).toBe("LOCAL");
    expect(extractIataCode("  hkg-01 ")).toBe("HKG");
    expect(extractIataCode("")).toBe("");
    expect(extractIataCode(undefined)).toBe("");
  });

  it("resolves locale safely", () => {
    expect(resolveLocale("zh")).toBe("zh");
    expect(resolveLocale("zh-CN")).toBe("zh");
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("fr-FR")).toBe("en");
  });

  it("formats default, hidden fields, custom separator, and custom templates", () => {
    const data = {
      colo: "LHR",
      ip: "114.51.4.191",
      loc: "CN",
      tls: "TLSv1.3",
      ts: "1720888408.335",
      uag: "${ip} $&",
      iata: "英国伦敦",
      iataCode: "LHR",
      locale: "zh" as const,
    };

    expect(formatTrace(data)).toBe("[LHR]英国伦敦 · 114.51.4.191 · CN");
    expect(formatTrace(data, { hideIp: true })).toBe("[LHR]英国伦敦 · CN");
    expect(formatTrace(data, { hideLoc: true })).toBe("[LHR]英国伦敦 · 114.51.4.191");
    expect(formatTrace(data, { separator: " | " })).toBe("[LHR]英国伦敦 | 114.51.4.191 | CN");

    // Template overrides hideIp/hideLoc and replaces all occurrences safely without double-expanding
    expect(
      formatTrace(data, {
        hideIp: true,
        hideLoc: true,
        template:
          "位置：${loc} · IP：${ip} · [${colo}]${iata} / ${iata} · UAG:${uag} · ${missing}",
      })
    ).toBe("位置：CN · IP：114.51.4.191 · [LHR]英国伦敦 / 英国伦敦 · UAG:${ip} $& ·");
  });

  it("fetches trace and resolves IATA online", async () => {
    const mockFetch = createMockFetch();
    vi.stubGlobal("fetch", mockFetch);

    const result = await getFormattedTrace({ locale: "zh" });
    expect(result.data.colo).toBe("SJC-PIG");
    expect(result.data.iataCode).toBe("SJC");
    expect(result.data.iata).toBe("美国圣何塞");
    expect(result.formatted).toBe("[SJC-PIG]美国圣何塞 · 114.51.4.191 · CN");
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent requests and caches results", async () => {
    const mockFetch = createMockFetch();
    vi.stubGlobal("fetch", mockFetch);

    const [a, b] = await Promise.all([
      getTraceInfo({ locale: "en" }),
      getTraceInfo({ locale: "en" }),
    ]);

    expect(a.iata).toBe("San Jose, United States");
    expect(b.iata).toBe("San Jose, United States");
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // Subsequent call uses cache
    await getTraceInfo({ locale: "en" });
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // cache: false refetches
    await getTraceInfo({ locale: "en", cache: false });
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it("does not cache rejected trace requests", async () => {
    const failingFetch = createMockFetch({ traceStatus: 500 });
    vi.stubGlobal("fetch", failingFetch);

    await expect(getTraceInfo({ locale: "en" })).rejects.toThrow("HTTP 500");

    const okFetch = createMockFetch();
    vi.stubGlobal("fetch", okFetch);

    const data = await getTraceInfo({ locale: "en" });
    expect(data.colo).toBe("SJC-PIG");
  });

  it("resolves offline IATA via iataMap and global enableOfflineIata without hitting IATA API", async () => {
    const mockFetch = createMockFetch();
    vi.stubGlobal("fetch", mockFetch);

    const viaParam = await getTraceInfo({
      locale: "zh",
      iataMode: "offline",
      iataMap: IATA_MAP,
    });
    expect(viaParam.iata).toBe("美国圣何塞");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    clearTraceCache();
    enableOfflineIata();

    const viaGlobal = await getTraceInfo({
      locale: "en",
      iataMode: "offline",
    });
    expect(viaGlobal.iata).toBe("San Jose, United States");
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("supports custom iataMode resolver function", async () => {
    const mockFetch = createMockFetch();
    vi.stubGlobal("fetch", mockFetch);

    const data = await getTraceInfo({
      locale: "en",
      iataMode: (colo, locale) => `Custom(${colo}:${locale})`,
    });
    expect(data.iata).toBe("Custom(SJC-PIG:en)");
  });

  it("mounts and renders DOM elements honoring legacy data-* attributes", async () => {
    const mockFetch = createMockFetch();
    vi.stubGlobal("fetch", mockFetch);

    document.body.innerHTML = `
      <div class="cloudflare-trace-info">Loading...</div>
      <div class="cloudflare-trace-info" data-hide-ip></div>
      <div class="cloudflare-trace-info" data-hide-loc></div>
      <div class="cloudflare-trace-info" data-template="DC:[${"${colo}"}]${"${iata}"} TLS:${"${tls}"}"></div>
    `;

    await renderTraceElements({ locale: "zh" });

    const els = document.querySelectorAll(".cloudflare-trace-info");
    expect(els[0]?.textContent).toBe("[SJC-PIG]美国圣何塞 · 114.51.4.191 · CN");
    expect(els[0]?.getAttribute("data-trace-state")).toBe("loaded");
    expect(els[1]?.textContent).toBe("[SJC-PIG]美国圣何塞 · CN");
    expect(els[2]?.textContent).toBe("[SJC-PIG]美国圣何塞 · 114.51.4.191");
    expect(els[3]?.textContent).toBe("DC:[SJC-PIG]美国圣何塞 TLS:TLSv1.3");
    // Shared cache across all 4 elements -> only 1 trace fetch + 1 IATA fetch!
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("cancels DOM update when mountTraceInfo cleanup is invoked", async () => {
    let resolveTrace!: (value: Response) => void;
    const pendingFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveTrace = resolve;
        })
    );

    const el = document.createElement("span");
    el.textContent = "Initial";

    const cleanup = mountTraceInfo(el, {
      fetch: pendingFetch as unknown as typeof fetch,
      iataMode: "offline",
      iataMap: IATA_MAP,
      locale: "en",
    });

    cleanup();
    resolveTrace(new Response(SAMPLE_TRACE, { status: 200 }));
    await new Promise((r) => setTimeout(r, 10));

    expect(el.textContent).toBe("Initial");
  });
});
