import { autoRenderTraceElements } from "../core/dom.js";
import { registerOfflineIata } from "../core/iata-registry.js";
import { IATA_MAP } from "../iata/data.js";

export * from "../core/index.js";
export {
  createOfflineIataResolver,
  enableOfflineIata,
  IATA_EN,
  IATA_MAP,
  IATA_ZH,
  lookupIata,
} from "../iata/index.js";

registerOfflineIata(IATA_MAP);
autoRenderTraceElements({ iataMode: "offline", allowHtml: true });
