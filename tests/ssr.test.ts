// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as core from "../src/index.js";
import * as iata from "../src/iata/index.js";
import * as element from "../src/element/index.js";
import * as register from "../src/element/register.js";
import * as svelte from "../src/svelte/index.js";

describe("SSR safety (Node environment without DOM)", () => {
  it("imports and runs pure utilities without window/document/HTMLElement", () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const parsed = core.parseTrace("colo=LHR\nip=1.1.1.1\nloc=GB\n");
    expect(parsed.colo).toBe("LHR");

    const region = iata.lookupIata("LHR", "zh");
    expect(region).toBe("英国伦敦");

    const formatted = core.formatTrace({
      ...parsed,
      iata: region,
      iataCode: "LHR",
      locale: "zh",
    });
    expect(formatted).toBe("[LHR]英国伦敦 · 1.1.1.1 · GB");

    // Web Component registration and autoRender are safe no-ops on server
    expect(() => element.defineCloudflareTraceElement()).not.toThrow();
    expect(() => register.defineCloudflareTraceElement()).not.toThrow();
    expect(() => core.autoRenderTraceElements()).not.toThrow();

    // Svelte store subscribes cleanly on server without fetching
    const store = svelte.createCloudflareTraceStore();
    let initialLoading: boolean | undefined;
    const unsub = store.subscribe((state) => {
      initialLoading = state.loading;
    });
    expect(initialLoading).toBe(true);
    unsub();
  });
});
