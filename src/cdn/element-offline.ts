import { registerOfflineIata } from "../core/iata-registry.js";
import { defineCloudflareTraceElement } from "../element/index.js";
import { IATA_MAP } from "../iata/data.js";

export * from "../core/index.js";
export {
  CloudflareTraceInfoElement,
  DEFAULT_TAG_NAME,
  defineCloudflareTraceElement,
} from "../element/index.js";
export {
  createOfflineIataResolver,
  enableOfflineIata,
  IATA_EN,
  IATA_MAP,
  IATA_ZH,
  lookupIata,
} from "../iata/index.js";

registerOfflineIata(IATA_MAP);
defineCloudflareTraceElement();
