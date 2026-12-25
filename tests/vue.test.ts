import { createApp, h, nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRegisteredOfflineIata, clearTraceCache } from "../src/index.js";
import { enableOfflineIata } from "../src/iata/index.js";
import { CloudflareTraceInfo, CloudflareTracePlugin } from "../src/vue/index.js";

const SAMPLE_TRACE = "colo=HKG\nip=10.0.0.1\nloc=HK\ntls=TLSv1.3\n";

describe("Vue 3 adapter", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    clearTraceCache();
    clearRegisteredOfflineIata();
    enableOfflineIata();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders CloudflareTraceInfo component with slots and events", async () => {
    const mockFetch = vi.fn(async () => new Response(SAMPLE_TRACE, { status: 200 }));
    vi.stubGlobal("fetch", mockFetch);

    const onLoad = vi.fn();

    const app = createApp({
      render() {
        return h(
          CloudflareTraceInfo,
          {
            tag: "p",
            locale: "zh",
            iataMode: "offline",
            loadingText: "加载中...",
            onLoad,
          },
          {
            default: ({ formatted }: { formatted: string }) => `Vue: ${formatted}`,
          }
        );
      },
    });

    app.mount(container);
    await nextTick();

    await vi.waitFor(() => {
      expect(container.querySelector("p")?.getAttribute("data-trace-state")).toBe("loaded");
    });

    expect(container.textContent).toBe("Vue: [HKG]中国香港 · 10.0.0.1 · HK");
    expect(onLoad).toHaveBeenCalledTimes(1);

    app.unmount();
  });

  it("registers globally via CloudflareTracePlugin", () => {
    const app = createApp({ render: () => null });
    app.use(CloudflareTracePlugin);
    expect(app.component("CloudflareTraceInfo")).toBeDefined();
  });
});
