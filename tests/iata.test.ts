import { describe, expect, it } from "vitest";
import {
  createOfflineIataResolver,
  IATA_EN,
  IATA_MAP,
  IATA_ZH,
  lookupIata,
} from "../src/iata/index.js";

describe("offline IATA module", () => {
  it("contains all zh and en entries matching in size", () => {
    const zhKeys = Object.keys(IATA_ZH);
    const enKeys = Object.keys(IATA_EN);
    expect(zhKeys.length).toBeGreaterThan(300);
    expect(zhKeys.length).toBe(enKeys.length);
    expect(IATA_MAP.zh).toBe(IATA_ZH);
    expect(IATA_MAP.en).toBe(IATA_EN);
  });

  it("looks up known codes, suffixed colos, LOCAL, and unknown fallbacks accurately", () => {
    expect(lookupIata("LHR", "zh")).toBe("英国伦敦");
    expect(lookupIata("LHR", "en")).toBe("London, United Kingdom");
    expect(lookupIata("SJC-PIG", "zh")).toBe("美国圣何塞");
    expect(lookupIata("SJC-PIG", "en")).toBe("San Jose, United States");
    expect(lookupIata("LOCAL", "zh")).toBe("本地网络");
    expect(lookupIata("LOCAL", "en")).toBe("LOCAL");
    expect(lookupIata("ZZZ", "zh")).toBe("未知");
    expect(lookupIata("ZZZ", "en")).toBe("Unknown");
    expect(lookupIata("ZZZ", "en", "N/A")).toBe("N/A");
  });

  it("creates custom offline resolver with overrides", async () => {
    const resolver = createOfflineIataResolver({
      zh: { ZZZ: "自定义节点" },
      en: { ZZZ: "Custom Node" },
    });

    const ctx = {
      iataApiBaseUrl: "https://iata.isteed.cc",
      timeout: 8000,
      unknownIataText: "Unknown",
    };

    expect(await resolver("ZZZ", "zh", ctx)).toBe("自定义节点");
    expect(await resolver("ZZZ", "en", ctx)).toBe("Custom Node");
    expect(await resolver("LHR", "en", ctx)).toBe("London, United Kingdom");
    expect(await resolver("XXX", "en", ctx)).toBe("Unknown");
  });
});
