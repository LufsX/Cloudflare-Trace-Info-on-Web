# Cloudflare-Trace-Info-on-Web

[![npm](https://img.shields.io/npm/v/cloudflare-trace-info-on-web)](https://www.npmjs.com/package/cloudflare-trace-info-on-web)
[![license](https://img.shields.io/github/license/LufsX/Cloudflare-Trace-Info-on-Web)](./LICENSE)

零运行时依赖、支持 SSR 与 TypeScript 的通用包，可在几乎所有前端框架与原生 HTML 中便捷获取、格式化并展示 Cloudflare `/cdn-cgi/trace` 网关追踪信息。

A zero-dependency, SSR-safe, TypeScript-first universal package to fetch, format, and display Cloudflare `/cdn-cgi/trace` gateway info across almost any web framework and plain HTML.

默认展示效果 / Default output:

```plaintext
# 中文环境 / Chinese locale
[LHR]英国伦敦 · 114.51.4.191 · CN

# 其它语言环境 / Other locales
[LHR]London, United Kingdom · 114.51.4.191 · CN
```

---

## 特性 Features

- **全框架开箱即用**：内置 React (Next.js App Router `"use client"` 就绪)、Vue 3 (Nuxt 3)、Svelte 3/4/5 (SvelteKit)、SolidJS、原生 Web Component (`<cloudflare-trace-info>`) 以及无框架 Vanilla JS / CDN 脚本。
- **体积可控、按需引入**：默认在线 IATA API 模式体积极小；内置 338 个中英 IATA 节点离线词典作为独立子路径 `cloudflare-trace-info-on-web/iata`，支持 Tree-shaking。
- **自动缓存与并发去重**：同页多个组件或元素并发挂载时自动复用请求，避免重复请求 `/cdn-cgi/trace` 与 IATA 接口。
- **SSR 安全**：在 Next.js、Nuxt、Astro、SvelteKit、SolidStart、Cloudflare Workers 等无 DOM 环境下可安全导入运行。
- **向后兼容**：保留并重构了根目录的 `cftiw.min.js`（离线版）与 `cftiwo.min.js`（在线版）CDN 脚本，兼容原有 `.cloudflare-trace-info` 与 `data-*` 用法。

---

## 安装 Installation

```bash
npm install cloudflare-trace-info-on-web
# or
pnpm add cloudflare-trace-info-on-web
# or
yarn add cloudflare-trace-info-on-web
```

---

## 各框架快速使用 Framework Usage

### 1. React / Next.js / Remix / Preact

`cloudflare-trace-info-on-web/react` 已内置 `"use client"` 指令，可在 Next.js App Router 中直接使用。

```tsx
import { CloudflareTraceInfo, useCloudflareTrace } from "cloudflare-trace-info-on-web/react";

// 组件用法 / Component
export function Footer() {
  return (
    <footer>
      {/* 基础用法 */}
      <CloudflareTraceInfo>加载中...</CloudflareTraceInfo>

      {/* 隐藏 IP / 隐藏地区 / 自定义模版 */}
      <CloudflareTraceInfo hideIp as="div" className="text-sm text-gray-500" />
      <CloudflareTraceInfo template="节点：[${colo}]${iata} · TLS：${tls}" />

      {/* Render Prop 自定义渲染 */}
      <CloudflareTraceInfo>
        {({ data, formatted, loading, error, refresh }) =>
          loading ? (
            <span>Loading...</span>
          ) : error ? (
            <button onClick={refresh}>重试</button>
          ) : (
            <span title={data?.http}>{formatted}</span>
          )
        }
      </CloudflareTraceInfo>
    </footer>
  );
}

// Hook 用法 / Hook
export function CustomTrace() {
  const { data, formatted, loading, error, refresh } = useCloudflareTrace({
    hideIp: false,
    locale: "auto",
  });

  if (loading) return <span>Loading...</span>;
  if (error) return <button onClick={refresh}>Retry</button>;
  return <span>{formatted} ({data?.tls})</span>;
}
```

---

### 2. Vue 3 / Nuxt 3

```vue
<script setup lang="ts">
import { CloudflareTraceInfo, useCloudflareTrace } from "cloudflare-trace-info-on-web/vue";

// Composable 用法（也支持传入 ref 或 getter 实现响应式）
const { data, formatted, loading, error, refresh } = useCloudflareTrace({
  hideIp: false,
});
</script>

<template>
  <!-- 组件用法 -->
  <CloudflareTraceInfo loading-text="加载中..." />
  <CloudflareTraceInfo hide-ip tag="div" />
  <CloudflareTraceInfo template="数据中心：[${colo}]${iata} · IP：${ip}" />

  <!-- 作用域插槽 -->
  <CloudflareTraceInfo>
    <template #loading>Loading...</template>
    <template #error="{ refresh }">
      <button @click="refresh">重试</button>
    </template>
    <template #default="{ formatted, data }">
      <span>{{ formatted }} ({{ data?.http }})</span>
    </template>
  </CloudflareTraceInfo>
</template>
```

全局注册插件（可选）：

```ts
import { createApp } from "vue";
import { CloudflareTracePlugin } from "cloudflare-trace-info-on-web/vue";
import App from "./App.vue";

createApp(App).use(CloudflareTracePlugin).mount("#app");
```

---

### 3. Svelte 3 / 4 / 5 / SvelteKit

零 `svelte` 依赖，原生兼容 Svelte Store 协议与 Svelte Action：

```svelte
<script lang="ts">
  import { cloudflareTrace, createCloudflareTraceStore } from "cloudflare-trace-info-on-web/svelte";

  const trace = createCloudflareTraceStore({ hideIp: false });
</script>

<!-- 方式一：Action（最简洁） -->
<span use:cloudflareTrace={{ hideIp: true }}>加载中...</span>

<!-- 方式二：Store -->
{#if $trace.loading}
  <span>加载中...</span>
{:else if $trace.error}
  <button on:click={() => trace.refresh()}>重试</button>
{:else}
  <span>{$trace.formatted}</span>
{/if}
```

---

### 4. SolidJS / SolidStart

```tsx
import { createCloudflareTrace } from "cloudflare-trace-info-on-web/solid";

export function TraceBadge() {
  const trace = createCloudflareTrace({ hideIp: false });

  return (
    <span>
      {trace.loading() ? "Loading..." : trace.formatted()}
    </span>
  );
}
```

---

### 5. Web Component（适用于 Astro / Angular / Qwik / Lit / Alpine / 任意框架）

`<cloudflare-trace-info>` 采用 Light DOM 渲染，可直接继承外部 CSS / Tailwind 样式。

```ts
// 自动注册 <cloudflare-trace-info>
import "cloudflare-trace-info-on-web/register";
// 或手动注册（可自定义标签名）
// import { defineCloudflareTraceElement } from "cloudflare-trace-info-on-web/element";
// defineCloudflareTraceElement("cloudflare-trace-info");
```

```html
<cloudflare-trace-info>加载中...</cloudflare-trace-info>
<cloudflare-trace-info hide-ip></cloudflare-trace-info>
<cloudflare-trace-info hide-loc locale="en"></cloudflare-trace-info>
<cloudflare-trace-info
  template="位置：${loc} · IP：${ip} · 节点：[${colo}]${iata}"
  error-text="获取失败"
></cloudflare-trace-info>
```

支持事件：`trace-load` (`event.detail` 为 `{ data, formatted }`) 与 `trace-error` (`event.detail` 为 `{ error }`)；元素实例提供 `.data`、`.formatted`、`.loading`、`.error` 与 `.refresh()`。

> **Angular 提示**：在组件或模块中配置 `schemas: [CUSTOM_ELEMENTS_SCHEMA]` 即可在模板中直接使用 `<cloudflare-trace-info>`。

---

### 6. 原生 JS / TypeScript / Headless Core API

适用于任意框架、Node.js、Edge Runtime 或自定义渲染逻辑：

```ts
import {
  getTraceInfo,
  getFormattedTrace,
  formatTrace,
  parseTrace,
  mountTraceInfo,
  renderTraceElements,
} from "cloudflare-trace-info-on-web";

// 1. 获取结构化数据
const data = await getTraceInfo({ locale: "auto" });
console.log(data.colo, data.iata, data.ip, data.loc, data.tls);

// 2. 获取结构化数据 + 格式化文本
const { formatted } = await getFormattedTrace({
  hideIp: false,
  template: "[${colo}]${iata} · ${ip} · ${loc}",
});

// 3. 挂载到单个 DOM 元素（返回 cleanup 函数）
const cleanup = mountTraceInfo(document.querySelector("#trace")!, {
  hideIp: true,
});

// 4. 批量渲染页面中所有 .cloudflare-trace-info 元素
await renderTraceElements();
```

---

### 7. 离线 IATA 词典模式 Offline Mode

默认情况下，包通过 `https://iata.isteed.cc` 在线查询 IATA 地区名以保持极小体积。如果希望**完全离线、零外部 API 依赖**（适用于内网、严格 CSP 等环境），只需引入 `cloudflare-trace-info-on-web/iata`：

```ts
// 方式 A：应用启动时全局注册一次（推荐，对所有组件/Hook/Web Component 生效）
import { enableOfflineIata } from "cloudflare-trace-info-on-web/iata";
enableOfflineIata();

// 然后在任意位置传 iataMode: "offline"（或属性 iata-mode="offline"）
// <CloudflareTraceInfo iataMode="offline" />
// <cloudflare-trace-info iata-mode="offline"></cloudflare-trace-info>

// 方式 B：按需传入词典或自定义解析器
import { createOfflineIataResolver, lookupIata } from "cloudflare-trace-info-on-web/iata";
import { getFormattedTrace } from "cloudflare-trace-info-on-web";

const { formatted } = await getFormattedTrace({
  iataMode: createOfflineIataResolver(),
});

// 同步查询单个 IATA 代码
lookupIata("SJC-PIG", "zh"); // => "美国圣何塞"
lookupIata("LHR", "en");     // => "London, United Kingdom"
```

---

### 8. 无构建工具 / HTML 直接通过 CDN 引入（兼容旧版用法）

#### 在线版（体积更小，推荐）

```html
<script defer src="https://cdn.jsdelivr.net/npm/cloudflare-trace-info-on-web/cftiwo.min.js"></script>
<div class="cloudflare-trace-info">加载完成前显示的文本</div>
```

#### 离线版（内置全部中英 IATA 数据）

```html
<script defer src="https://cdn.jsdelivr.net/npm/cloudflare-trace-info-on-web/cftiw.min.js"></script>
<div class="cloudflare-trace-info">加载完成前显示的文本</div>
```

#### Web Component CDN 版

```html
<script defer src="https://cdn.jsdelivr.net/npm/cloudflare-trace-info-on-web/dist/cdn/element.min.js"></script>
<cloudflare-trace-info>加载中...</cloudflare-trace-info>
```

#### `data-*` 属性支持（兼容旧版）

```html
<!-- 隐藏 IP 信息 -->
<div class="cloudflare-trace-info" data-hide-ip></div>
<!-- 隐藏位置信息 -->
<div class="cloudflare-trace-info" data-hide-loc></div>
<!-- 自定义内容模版 -->
<div
  class="cloudflare-trace-info"
  data-template="位置：${loc} · IP：${ip} · 数据中心：[${colo}]${iata} · TLS 版本：${tls} · 时间戳：${ts}"
></div>
```

> 当 `data-template`（或 `template`）有内容时，`data-hide-ip` 与 `data-hide-loc` 不会生效。所有 `/cdn-cgi/trace` 返回的字段均可用 `${key}` 引用，额外支持 `${iata}`（地区名）与 `${iataCode}`（提取后的三字码）。

---

## 配置项总览 Options Reference

| 参数 Option | 类型 Type | 默认值 Default | 说明 Description |
| --- | --- | --- | --- |
| `traceUrl` | `string` | `"/cdn-cgi/trace"` | Trace 接口地址 |
| `iataMode` | `"online" \| "offline" \| IataResolver` | `"online"` | IATA 解析方式（在线 API / 离线词典 / 自定义函数） |
| `iataApiBaseUrl` | `string` | `"https://iata.isteed.cc"` | 在线 IATA API 基础地址 |
| `iataMap` | `IataDictionary` | — | 自定义或从 `/iata` 导入的离线词典 |
| `locale` | `"auto" \| "zh" \| "en" \| string` | `"auto"` | 展示语言（默认自动检测浏览器语言） |
| `unknownIataText` | `string` | `"未知"` / `"Unknown"` | 无法匹配 IATA 时的兜底文案 |
| `hideIp` | `boolean` | `false` | 默认格式中隐藏 IP |
| `hideLoc` | `boolean` | `false` | 默认格式中隐藏地区代码 |
| `template` | `string` | — | 自定义模版，如 `"[${colo}]${iata} · ${ip}"` |
| `separator` | `string` | `" · "` | 默认格式分隔符 |
| `cache` | `boolean` | `true` | 是否启用内存缓存与并发请求去重 |
| `timeout` | `number` | `8000` | 请求超时时间（ms），设为 `0` 禁用 |
| `fetch` | `typeof fetch` | `globalThis.fetch` | 自定义 `fetch` 实现（便于代理或测试） |

---

## 子路径导出 Package Entrypoints

| Import Path | 用途 |
| --- | --- |
| `cloudflare-trace-info-on-web` | 核心 API（`getTraceInfo`、`getFormattedTrace`、`formatTrace`、`parseTrace`、`mountTraceInfo`、`renderTraceElements` 等） |
| `cloudflare-trace-info-on-web/iata` | 离线 IATA 词典与工具（`enableOfflineIata`、`lookupIata`、`createOfflineIataResolver`、`IATA_MAP`、`IATA_ZH`、`IATA_EN`） |
| `cloudflare-trace-info-on-web/element` | Web Component 类与注册函数（`CloudflareTraceInfoElement`、`defineCloudflareTraceElement`） |
| `cloudflare-trace-info-on-web/register` | 副作用导入，自动注册 `<cloudflare-trace-info>` |
| `cloudflare-trace-info-on-web/react` | React / Next.js 适配器（`CloudflareTraceInfo`、`useCloudflareTrace`） |
| `cloudflare-trace-info-on-web/vue` | Vue 3 / Nuxt 3 适配器（`CloudflareTraceInfo`、`useCloudflareTrace`、`CloudflareTracePlugin`） |
| `cloudflare-trace-info-on-web/svelte` | Svelte 3/4/5 适配器（`createCloudflareTraceStore`、`cloudflareTrace` Action） |
| `cloudflare-trace-info-on-web/solid` | SolidJS 适配器（`createCloudflareTrace`） |

---

## 开发与发布 Development

```bash
pnpm install
pnpm run typecheck
pnpm run test
pnpm run build
```

## License

[MIT](./LICENSE)
