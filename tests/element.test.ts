import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRegisteredOfflineIata, clearTraceCache } from "../src/index.js";
import {
  CloudflareTraceInfoElement,
  defineCloudflareTraceElement,
} from "../src/element/index.js";
import { enableOfflineIata } from "../src/iata/index.js";

const SAMPLE_TRACE = "colo=LHR\nip=1.2.3.4\nloc=GB\ntls=TLSv1.3\n";

describe("Web Component <cloudflare-trace-info>", () => {
  beforeEach(() => {
    clearTraceCache();
    clearRegisteredOfflineIata();
    enableOfflineIata();
    defineCloudflareTraceElement();
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders formatted trace info, dispatches trace-load, and reacts to attribute changes", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    vi.stubGlobal("fetch", mockFetch);

    const loadedEvents: unknown[] = [];
    const el = document.createElement("cloudflare-trace-info") as CloudflareTraceInfoElement;
    el.setAttribute("locale", "zh");
    el.setAttribute("iata-mode", "offline");
    el.textContent = "Loading...";
    el.addEventListener("trace-load", (event) => {
      loadedEvents.push((event as CustomEvent).detail);
    });

    document.body.appendChild(el);

    await vi.waitFor(() => {
      expect(el.getAttribute("data-trace-state")).toBe("loaded");
    });

    expect(el.textContent).toBe("[LHR]英国伦敦 · 1.2.3.4 · GB");
    expect(el.data?.colo).toBe("LHR");
    expect(loadedEvents).toHaveLength(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Format attribute change should NOT refetch
    el.setAttribute("hide-ip", "");
    expect(el.textContent).toBe("[LHR]英国伦敦 · GB");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    el.setAttribute("template", "${colo}|${iata}|${tls}");
    expect(el.textContent).toBe("LHR|英国伦敦|TLSv1.3");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // refresh() bypasses cache and refetches
    await el.refresh();
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("handles errors gracefully with error-text and trace-error event", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("error", { status: 503 }))
    );

    const errors: Error[] = [];
    const el = document.createElement("cloudflare-trace-info") as CloudflareTraceInfoElement;
    el.setAttribute("error-text", "Unavailable");
    el.addEventListener("trace-error", (event) => {
      errors.push((event as CustomEvent<{ error: Error }>).detail.error);
    });

    document.body.appendChild(el);

    await vi.waitFor(() => {
      expect(el.getAttribute("data-trace-state")).toBe("error");
    });

    expect(el.textContent).toBe("Unavailable");
    expect(errors).toHaveLength(1);
  });
});
