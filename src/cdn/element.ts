import { defineCloudflareTraceElement } from "../element/index.js";

export * from "../core/index.js";
export {
  CloudflareTraceInfoElement,
  DEFAULT_TAG_NAME,
  defineCloudflareTraceElement,
} from "../element/index.js";

defineCloudflareTraceElement();
