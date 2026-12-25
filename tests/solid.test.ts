import { createRoot, createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRegisteredOfflineIata, clearTraceCache } from "../src/index.js";
import { enableOfflineIata } from "../src/iata/index.js";
import { createCloudflareTrace } from "../src/solid/index.js";

const SAMPLE_TRACE = "colo=FRA\nip=198.51.100.2\nloc=DE\ntls=TLSv1.3\n";

describe("SolidJS adapter", () => {
  beforeEach(() => {
    clearTraceCache();
    clearRegisteredOfflineIata();
    enableOfflineIata();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads trace reactively and recomputes formatted text without refetching", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    vi.stubGlobal("fetch", mockFetch);

    let dispose!: () => void;
    let setHideIp!: (v: boolean) => void;
    let trace!: ReturnType<typeof createCloudflareTrace>;

    createRoot((d) => {
      dispose = d;
      const [hideIp, _setHideIp] = createSignal(false);
      setHideIp = _setHideIp;
      trace = createCloudflareTrace(() => ({
        locale: "zh",
        iataMode: "offline",
        hideIp: hideIp(),
      }));
    });

    await vi.waitFor(() => {
      expect(trace.loading()).toBe(false);
    });

    expect(trace.formatted()).toBe("[FRA]德国法兰克福 · 198.51.100.2 · DE");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    setHideIp(true);
    expect(trace.formatted()).toBe("[FRA]德国法兰克福 · DE");
    expect(mockFetch).toHaveBeenCalledTimes(1);

    dispose();
  });
});
