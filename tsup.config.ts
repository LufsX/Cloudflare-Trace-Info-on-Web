import { defineConfig } from "tsup";

const sharedExternal = ["react", "vue", "solid-js"];

const utf8EsbuildOptions = (options: { charset?: "ascii" | "utf8" }) => {
  options.charset = "utf8";
};

export default defineConfig([
  // Core, IATA, Web Component, Vue, Svelte, Solid (ESM + CJS + DTS)
  {
    entry: {
      index: "src/index.ts",
      iata: "src/iata/index.ts",
      element: "src/element/index.ts",
      register: "src/element/register.ts",
      vue: "src/vue/index.ts",
      svelte: "src/svelte/index.ts",
      solid: "src/solid/index.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    splitting: true,
    treeshake: true,
    target: "es2020",
    external: sharedExternal,
    esbuildOptions: utf8EsbuildOptions,
  },
  // React adapter with "use client" banner for Next.js App Router / RSC
  {
    entry: {
      react: "src/react/index.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    splitting: false,
    treeshake: false,
    target: "es2020",
    external: sharedExternal,
    banner: {
      js: '"use client";',
    },
    esbuildOptions: utf8EsbuildOptions,
  },
  // Unminified CDN / legacy drop-in scripts (cftiw.js, cftiwo.js)
  {
    entry: {
      cftiw: "src/cdn/cftiw.ts",
      cftiwo: "src/cdn/cftiwo.ts",
    },
    outDir: "dist/cdn",
    format: ["iife"],
    globalName: "CloudflareTraceInfo",
    minify: false,
    dts: false,
    clean: false,
    splitting: false,
    treeshake: true,
    target: "es2020",
    outExtension: () => ({ js: ".js" }),
    esbuildOptions: utf8EsbuildOptions,
  },
  // Minified CDN / legacy drop-in scripts + Web Component CDN bundles
  {
    entry: {
      cftiw: "src/cdn/cftiw.ts",
      cftiwo: "src/cdn/cftiwo.ts",
      element: "src/cdn/element.ts",
      "element-offline": "src/cdn/element-offline.ts",
    },
    outDir: "dist/cdn",
    format: ["iife"],
    globalName: "CloudflareTraceInfo",
    minify: true,
    dts: false,
    clean: false,
    splitting: false,
    treeshake: true,
    target: "es2020",
    outExtension: () => ({ js: ".min.js" }),
    esbuildOptions: utf8EsbuildOptions,
  },
]);
