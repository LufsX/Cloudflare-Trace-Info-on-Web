import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = resolve(process.cwd());

describe("built package artifacts", () => {
  it("emits 'use client' at line 1 of React ESM and CJS bundles", () => {
    const esm = readFileSync(resolve(root, "dist/react.js"), "utf8");
    const cjs = readFileSync(resolve(root, "dist/react.cjs"), "utf8");
    expect(esm.startsWith('"use client";')).toBe(true);
    expect(cjs.startsWith('"use client";')).toBe(true);
  });

  it("loads CJS bundles cleanly and shares offline IATA registry across chunks", () => {
    const core = require(resolve(root, "dist/index.cjs"));
    const iata = require(resolve(root, "dist/iata.cjs"));
    const svelte = require(resolve(root, "dist/svelte.cjs"));
    const element = require(resolve(root, "dist/element.cjs"));

    expect(typeof core.getTraceInfo).toBe("function");
    expect(typeof core.formatTrace).toBe("function");
    expect(typeof iata.enableOfflineIata).toBe("function");
    expect(typeof svelte.createCloudflareTraceStore).toBe("function");
    expect(typeof element.defineCloudflareTraceElement).toBe("function");

    core.clearRegisteredOfflineIata();
    iata.enableOfflineIata();
    expect(core.getRegisteredOfflineIata()).toBe(iata.IATA_MAP);
    core.clearRegisteredOfflineIata();
  });
});
