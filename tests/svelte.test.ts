import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRegisteredOfflineIata, clearTraceCache } from "../src/index.js";
import { enableOfflineIata } from "../src/iata/index.js";
import { cloudflareTrace, createCloudflareTraceStore } from "../src/svelte/index.js";
import type { TraceState } from "../src/index.js";

const SAMPLE_TRACE = "colo=SIN\nip=203.0.113.10\nloc=SG\ntls=TLSv1.3\n";

describe("Svelte adapter", () => {
  beforeEach(() => {
    clearTraceCache();
    clearRegisteredOfflineIata();
    enableOfflineIata();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("implements Svelte store contract and reacts to updateOptions", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    vi.stubGlobal("fetch", mockFetch);

    const store = createCloudflareTraceStore({
      locale: "zh",
      iataMode: "offline",
    });

    let latest: TraceState | undefined;
    const unsubscribe = store.subscribe((value) => {
      latest = value;
    });

    expect(latest?.loading).toBe(true);

    await vi.waitFor(() => {
      expect(latest?.loading).toBe(false);
    });

    expect(latest?.formatted).toBe("[SIN]新加坡 · 203.0.113.10 · SG");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Formatting option update should NOT refetch
    store.updateOptions({ hideIp: true });
    expect(latest?.formatted).toBe("[SIN]新加坡 · SG");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("works as a Svelte action with update and destroy", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    vi.stubGlobal("fetch", mockFetch);

    const el = document.createElement("span");
    el.textContent = "Loading...";

    const action = cloudflareTrace(el, {
      locale: "en",
      iataMode: "offline",
    });

    await vi.waitFor(() => {
      expect(el.getAttribute("data-trace-state")).toBe("loaded");
    });

    expect(el.textContent).toBe("[SIN]Singapore · 203.0.113.10 · SG");

    action.update?.({
      locale: "en",
      iataMode: "offline",
      hideLoc: true,
    });

    await vi.waitFor(() => {
      expect(el.textContent).toBe("[SIN]Singapore · 203.0.113.10");
    });

    action.destroy?.();
  });
});
