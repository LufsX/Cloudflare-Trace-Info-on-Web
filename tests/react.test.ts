import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRegisteredOfflineIata, clearTraceCache } from "../src/index.js";
import { IATA_MAP } from "../src/iata/index.js";
import { CloudflareTraceInfo } from "../src/react/index.js";

const SAMPLE_TRACE = "colo=NRT\nip=8.8.8.8\nloc=JP\ntls=TLSv1.3\n";

describe("React adapter", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    clearTraceCache();
    clearRegisteredOfflineIata();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders loading fallback then formatted trace info", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    const onLoad = vi.fn();

    await act(async () => {
      root.render(
        createElement(
          CloudflareTraceInfo,
          {
            as: "div",
            className: "trace-box",
            locale: "zh",
            iataMode: "offline",
            iataMap: IATA_MAP,
            fetch: mockFetch as unknown as typeof fetch,
            onLoad,
          },
          "Loading trace..."
        )
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".trace-box")?.getAttribute("data-trace-state")).toBe(
        "loaded"
      );
    });

    expect(container.textContent).toBe("[NRT]日本东京 · 8.8.8.8 · JP");
    expect(onLoad).toHaveBeenCalledTimes(1);

    // Re-rendering with hideIp should NOT refetch
    await act(async () => {
      root.render(
        createElement(CloudflareTraceInfo, {
          as: "div",
          className: "trace-box",
          locale: "zh",
          hideIp: true,
          iataMode: "offline",
          iataMap: IATA_MAP,
          fetch: mockFetch as unknown as typeof fetch,
        })
      );
    });

    expect(container.textContent).toBe("[NRT]日本东京 · JP");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("supports render prop children and errorFallback", async () => {
    const failingFetch = vi.fn(async () => new Response("fail", { status: 500 }));

    await act(async () => {
      root.render(
        createElement(CloudflareTraceInfo, {
          fetch: failingFetch as unknown as typeof fetch,
          errorFallback: (err) => `ERR:${err.message.includes("500")}`,
        })
      );
    });

    await vi.waitFor(() => {
      expect(container.textContent).toBe("ERR:true");
    });
  });
});
