var CloudflareTraceInfo = (function (exports) {
  'use strict';

  // src/core/format.ts
  var DEFAULT_SEPARATOR = " · ";
  var TEMPLATE_TOKEN_RE = /\$\{([a-zA-Z0-9_]+)\}/g;
  function formatTrace(data, options = {}) {
    const { hideIp = false, hideLoc = false, template, separator = DEFAULT_SEPARATOR } = options;
    if (template && template.trim().length > 0) {
      return template.replace(TEMPLATE_TOKEN_RE, (_match, key) => {
        const value = data[key];
        return value !== void 0 ? String(value) : "";
      }).trim();
    }
    const coloPrefix = data.colo ? `[${data.colo}]` : "";
    const parts = [`${coloPrefix}${data.iata ?? ""}`];
    if (!hideIp && data.ip) {
      parts.push(data.ip);
    }
    if (!hideLoc && data.loc) {
      parts.push(data.loc);
    }
    return parts.join(separator).trim();
  }

  // src/core/iata-registry.ts
  var REGISTRY_KEY = /* @__PURE__ */ Symbol.for("cloudflare-trace-info-on-web.offline-iata");
  function getGlobalStore() {
    return globalThis;
  }
  function registerOfflineIata(dictionary) {
    getGlobalStore()[REGISTRY_KEY] = dictionary;
  }
  function getRegisteredOfflineIata() {
    return getGlobalStore()[REGISTRY_KEY] ?? null;
  }
  function clearRegisteredOfflineIata() {
    getGlobalStore()[REGISTRY_KEY] = null;
  }

  // src/core/locale.ts
  function resolveLocale(locale = "auto") {
    if (locale && locale !== "auto") {
      return locale.toLowerCase().includes("zh") ? "zh" : "en";
    }
    if (typeof navigator !== "undefined" && typeof navigator.language === "string") {
      return navigator.language.toLowerCase().includes("zh") ? "zh" : "en";
    }
    return "en";
  }
  function getUnknownIataText(locale, custom) {
    if (typeof custom === "string") return custom;
    return locale === "zh" ? "未知" : "Unknown";
  }

  // src/core/parse.ts
  function parseTrace(rawText) {
    const result = {};
    if (!rawText) return result;
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex <= 0) continue;
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed.slice(eqIndex + 1).trim();
      if (key) {
        result[key] = value;
      }
    }
    return result;
  }
  function extractIataCode(colo) {
    if (!colo) return "";
    const normalized = colo.trim().toUpperCase();
    if (!normalized) return "";
    if (normalized === "LOCAL") return "LOCAL";
    const dashIndex = normalized.indexOf("-");
    const base = dashIndex > 0 ? normalized.slice(0, dashIndex) : normalized;
    return base.slice(0, 3);
  }

  // src/core/fetch.ts
  var DEFAULT_TRACE_URL = "/cdn-cgi/trace";
  var DEFAULT_IATA_API_BASE_URL = "https://iata.isteed.cc";
  var DEFAULT_TIMEOUT_MS = 8e3;
  var CACHE_KEY = /* @__PURE__ */ Symbol.for("cloudflare-trace-info-on-web.cache");
  function getSharedCache() {
    const store = globalThis;
    if (!store[CACHE_KEY]) {
      store[CACHE_KEY] = {
        rawTrace: /* @__PURE__ */ new Map(),
        iata: /* @__PURE__ */ new Map()
      };
    }
    return store[CACHE_KEY];
  }
  var rawTraceCache = getSharedCache().rawTrace;
  var iataCache = getSharedCache().iata;
  function getFetchImpl(customFetch) {
    const fn = customFetch ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new Error(
        "cloudflare-trace-info-on-web: global `fetch` is unavailable. Pass a custom `fetch` option."
      );
    }
    return fn;
  }
  function createTimedSignal(userSignal, timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (!timeoutMs || timeoutMs <= 0) {
      return { signal: userSignal, cleanup: () => {
      } };
    }
    if (typeof AbortController === "undefined") {
      return { signal: userSignal, cleanup: () => {
      } };
    }
    const controller = new AbortController();
    const onUserAbort = () => {
      controller.abort(userSignal?.reason);
    };
    if (userSignal) {
      if (userSignal.aborted) {
        controller.abort(userSignal.reason);
        return { signal: controller.signal, cleanup: () => {
        } };
      }
      userSignal.addEventListener("abort", onUserAbort, { once: true });
    }
    const timer = setTimeout(() => {
      controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer);
        if (userSignal) {
          userSignal.removeEventListener("abort", onUserAbort);
        }
      }
    };
  }
  function clearTraceCache() {
    rawTraceCache.clear();
    iataCache.clear();
  }
  async function fetchTraceRaw(options = {}) {
    const traceUrl = options.traceUrl ?? DEFAULT_TRACE_URL;
    const useCache = options.cache !== false && !options.fetch;
    if (useCache) {
      const cached = rawTraceCache.get(traceUrl);
      if (cached) return cached;
    }
    const doFetch = async () => {
      const fetchFn = getFetchImpl(options.fetch);
      const { signal, cleanup } = createTimedSignal(options.signal, options.timeout);
      try {
        const response = await fetchFn(traceUrl, signal ? { signal } : void 0);
        if (!response.ok) {
          throw new Error(
            `Failed to fetch Cloudflare trace data from "${traceUrl}" (HTTP ${response.status})`
          );
        }
        const text = await response.text();
        return parseTrace(text);
      } finally {
        cleanup();
      }
    };
    const promise = doFetch();
    if (useCache) {
      rawTraceCache.set(traceUrl, promise);
      promise.catch(() => {
        if (rawTraceCache.get(traceUrl) === promise) {
          rawTraceCache.delete(traceUrl);
        }
      });
    }
    return promise;
  }
  function lookupFromDictionary(dictionary, colo, locale) {
    const table = dictionary[locale];
    const normalized = colo.trim().toUpperCase();
    const code = extractIataCode(normalized);
    return table[normalized] ?? (code ? table[code] : void 0);
  }
  async function resolveIata(colo, options = {}) {
    const locale = resolveLocale(options.locale);
    const unknownText = getUnknownIataText(locale, options.unknownIataText);
    const code = extractIataCode(colo);
    if (!code) return unknownText;
    const mode = options.iataMode ?? "online";
    const baseUrl = (options.iataApiBaseUrl ?? DEFAULT_IATA_API_BASE_URL).replace(/\/+$/, "");
    const timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    if (typeof mode === "function") {
      try {
        const resolved = await mode(colo, locale, {
          signal: options.signal,
          fetch: options.fetch,
          iataApiBaseUrl: baseUrl,
          timeout,
          unknownIataText: unknownText
        });
        return resolved || unknownText;
      } catch {
        return unknownText;
      }
    }
    if (mode === "offline") {
      const dict = options.iataMap ?? getRegisteredOfflineIata();
      if (!dict) {
        if (typeof console !== "undefined" && typeof console.warn === "function") {
          console.warn(
            '[cloudflare-trace-info-on-web] `iataMode: "offline"` requires an IATA dictionary. Call `enableOfflineIata()` from "cloudflare-trace-info-on-web/iata" or pass `iataMap`.'
          );
        }
        return unknownText;
      }
      return lookupFromDictionary(dict, colo, locale) ?? unknownText;
    }
    const useCache = options.cache !== false && !options.fetch;
    const cacheKey = `${baseUrl}|${locale}|${code}`;
    if (useCache) {
      const cached = iataCache.get(cacheKey);
      if (cached) return cached;
    }
    const doFetchIata = async () => {
      const fetchFn = getFetchImpl(options.fetch);
      const { signal, cleanup } = createTimedSignal(options.signal, timeout);
      try {
        const url = `${baseUrl}/${encodeURIComponent(locale)}/${encodeURIComponent(code)}`;
        const response = await fetchFn(url, signal ? { signal } : void 0);
        if (!response.ok) {
          return unknownText;
        }
        const text = (await response.text()).trim();
        return text || unknownText;
      } catch {
        return unknownText;
      } finally {
        cleanup();
      }
    };
    const promise = doFetchIata();
    if (useCache) {
      iataCache.set(cacheKey, promise);
      promise.catch(() => {
        if (iataCache.get(cacheKey) === promise) {
          iataCache.delete(cacheKey);
        }
      });
    }
    return promise;
  }
  async function getTraceInfo(options = {}) {
    const locale = resolveLocale(options.locale);
    const raw = await fetchTraceRaw(options);
    const colo = raw.colo ?? "";
    const iataCode = extractIataCode(colo);
    const iata = await resolveIata(colo, { ...options, locale });
    return {
      ...raw,
      iata,
      iataCode,
      locale
    };
  }
  async function getFormattedTrace(options = {}) {
    const data = await getTraceInfo(options);
    const formatted = formatTrace(data, options);
    return { data, formatted };
  }

  // src/core/dom.ts
  function readElementOptions(element, overrides = {}) {
    const attrHideIp = element.hasAttribute("data-hide-ip");
    const attrHideLoc = element.hasAttribute("data-hide-loc");
    const attrTemplate = element.getAttribute("data-template") ?? void 0;
    const attrLocale = element.getAttribute("data-locale") ?? void 0;
    const attrTraceUrl = element.getAttribute("data-trace-url") ?? void 0;
    const attrIataMode = element.getAttribute("data-iata-mode");
    const attrIataApi = element.getAttribute("data-iata-api-base-url") ?? void 0;
    const attrSeparator = element.getAttribute("data-separator") ?? void 0;
    return {
      ...overrides,
      hideIp: overrides.hideIp ?? attrHideIp,
      hideLoc: overrides.hideLoc ?? attrHideLoc,
      template: overrides.template ?? attrTemplate,
      locale: overrides.locale ?? attrLocale,
      traceUrl: overrides.traceUrl ?? attrTraceUrl,
      iataMode: overrides.iataMode ?? attrIataMode ?? void 0,
      iataApiBaseUrl: overrides.iataApiBaseUrl ?? attrIataApi,
      separator: overrides.separator ?? attrSeparator
    };
  }
  function writeElementContent(element, content, allowHtml) {
    if (allowHtml) {
      element.innerHTML = content;
    } else {
      element.textContent = content;
    }
  }
  function mountTraceInfo(element, options = {}) {
    const merged = readElementOptions(element, options);
    const controller = typeof AbortController !== "undefined" ? new AbortController() : void 0;
    let cancelled = false;
    if (options.signal) {
      if (options.signal.aborted) {
        controller?.abort(options.signal.reason);
        cancelled = true;
      } else {
        options.signal.addEventListener(
          "abort",
          () => {
            cancelled = true;
            controller?.abort(options.signal?.reason);
          },
          { once: true }
        );
      }
    }
    if (merged.loadingText !== void 0 && !element.textContent?.trim()) {
      element.textContent = merged.loadingText;
    }
    element.setAttribute("data-trace-state", "loading");
    if (!cancelled) {
      getFormattedTrace({
        ...merged,
        signal: controller?.signal ?? options.signal
      }).then((result) => {
        if (cancelled) return;
        writeElementContent(element, result.formatted, merged.allowHtml === true);
        element.setAttribute("data-trace-state", "loaded");
        merged.onLoad?.(result);
      }).catch((err) => {
        if (cancelled) return;
        const error = err instanceof Error ? err : new Error(String(err));
        element.setAttribute("data-trace-state", "error");
        if (merged.errorText !== void 0) {
          element.textContent = merged.errorText;
        }
        merged.onError?.(error);
      });
    }
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }
  async function renderTraceElements(options = {}) {
    if (typeof document === "undefined") return;
    const root = options.root ?? document;
    const selector = options.selector ?? ".cloudflare-trace-info";
    const elements = Array.from(root.querySelectorAll(selector));
    if (!elements.length) return;
    await Promise.all(
      elements.map(async (element) => {
        const merged = readElementOptions(element, options);
        element.setAttribute("data-trace-state", "loading");
        try {
          const result = await getFormattedTrace(merged);
          writeElementContent(element, result.formatted, merged.allowHtml === true);
          element.setAttribute("data-trace-state", "loaded");
          merged.onLoad?.(result);
        } catch (err) {
          const error = err instanceof Error ? err : new Error(String(err));
          element.setAttribute("data-trace-state", "error");
          if (merged.errorText !== void 0) {
            element.textContent = merged.errorText;
          }
          merged.onError?.(error);
        }
      })
    );
  }
  function autoRenderTraceElements(options = {}) {
    if (typeof document === "undefined") return;
    const run = () => {
      void renderTraceElements(options);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", run, { once: true });
    } else {
      run();
    }
  }

  // src/iata/data.ts
  var IATA_ZH = {
    AMS: "荷兰阿姆斯特丹",
    AMM: "约旦安曼",
    ADL: "澳大利亚阿德莱德",
    QWJ: "巴西阿美利卡纳",
    ACC: "加纳阿克拉",
    AMD: "印度艾哈迈达巴德",
    IAD: "美国阿什本",
    AKL: "新西兰奥克兰",
    ATH: "希腊雅典",
    ARI: "智利阿里卡",
    ALG: "阿尔及利亚阿尔及尔",
    ALA: "哈萨克斯坦阿拉木图",
    LLK: "阿塞拜疆阿斯塔拉",
    ATL: "美国亚特兰大",
    BNE: "澳大利亚布里斯班",
    BCN: "西班牙巴塞罗那",
    BGW: "伊拉克巴格达",
    ASU: "巴拉圭亚松森",
    AAE: "阿尔及利亚安纳巴",
    BEG: "塞尔维亚贝尔格莱德",
    GYD: "阿塞拜疆巴库",
    BLR: "印度班加罗尔",
    TNR: "马达加斯加塔那那利佛",
    CBR: "澳大利亚堪培拉",
    BEL: "巴西贝伦",
    TXL: "德国柏林",
    BKK: "泰国曼谷",
    BOS: "美国波士顿",
    CPT: "南非开普敦",
    CNF: "巴西贝洛奥里藏特",
    BSR: "伊拉克巴士拉",
    CHC: "新西兰基督城",
    BEY: "黎巴嫩贝鲁特",
    BUF: "美国布法罗",
    BWN: "文莱斯里巴加湾市",
    BNU: "巴西布卢梅瑙",
    GUM: "关岛哈加特纳",
    BTS: "斯洛伐克布拉迪斯拉发",
    BRU: "比利时布鲁塞尔",
    YYC: "加拿大卡尔加里",
    BOG: "哥伦比亚波哥大",
    DKR: "塞内加尔达喀尔",
    DMM: "沙特阿拉伯达曼",
    MEL: "澳大利亚墨尔本",
    DOH: "卡塔尔多哈",
    OTP: "罗马尼亚布加勒斯特",
    CLT: "美国夏洛特",
    DAR: "坦桑尼亚达累斯萨拉姆",
    BSB: "巴西巴西利亚",
    BBI: "印度布巴内斯瓦尔",
    ORD: "美国芝加哥",
    EZE: "阿根廷布宜诺斯艾利斯",
    DXB: "阿联酋迪拜",
    JIB: "吉布提市",
    BUD: "匈牙利布达佩斯",
    CEB: "菲律宾宿务",
    NOU: "新喀里多尼亚努美阿",
    PER: "澳大利亚珀斯",
    DUR: "南非德班",
    KIV: "摩尔多瓦基希讷乌",
    CMH: "美国哥伦布",
    CFC: "巴西卡萨多尔",
    EBL: "伊拉克埃尔比勒",
    IXC: "印度昌迪加尔",
    DFW: "美国达拉斯",
    SYD: "澳大利亚悉尼",
    CPH: "丹麦哥本哈根",
    VCP: "巴西坎皮纳斯",
    CGD: "中国常德",
    HFA: "以色列海法",
    GBE: "博茨瓦纳哈博罗内",
    MAA: "印度钦奈",
    DEN: "美国丹佛",
    ORK: "爱尔兰科克",
    HRE: "津巴布韦哈拉雷",
    JED: "沙特阿拉伯吉达",
    PPT: "法属波利尼西亚塔希提",
    JNB: "南非约翰内斯堡",
    KWI: "科威特科威特城",
    DUB: "爱尔兰都柏林",
    DTW: "美国底特律",
    COR: "阿根廷科尔多瓦",
    SUV: "斐济苏瓦",
    DUS: "德国杜塞尔多夫",
    BAH: "巴林麦纳麦",
    KGL: "卢旺达基加利",
    CGP: "孟加拉国吉大港",
    HNL: "美国檀香山",
    CGB: "巴西库亚巴",
    HBA: "澳大利亚霍巴特",
    MCT: "阿曼马斯喀特",
    CMB: "斯里兰卡科伦坡",
    IAH: "美国休斯顿",
    EDI: "英国爱丁堡",
    LOS: "尼日利亚拉各斯",
    CWB: "巴西库里提巴",
    FRA: "德国法兰克福",
    LAD: "安哥拉罗安达",
    IND: "美国印第安纳波利斯",
    DAC: "孟加拉国达卡",
    FLN: "巴西弗洛里亚诺波利斯",
    NJF: "伊拉克纳杰夫",
    JAX: "美国杰克逊维尔",
    GVA: "瑞士日内瓦",
    FOR: "巴西福塔莱萨",
    MPM: "莫桑比克马普托",
    FUO: "中国佛山",
    XNH: "伊拉克纳西里耶",
    MBA: "肯尼亚蒙巴萨",
    MCI: "美国堪萨斯城",
    ZDM: "拉马拉",
    GOT: "瑞典哥德堡",
    GEO: "圭亚那乔治敦",
    FUK: "日本福冈",
    HAM: "德国汉堡",
    LAS: "美国拉斯维加斯",
    RUH: "沙特阿拉伯利雅得",
    NBO: "肯尼亚内罗毕",
    GYN: "巴西戈亚尼亚",
    FOC: "中国福州",
    LAX: "美国洛杉矶",
    CAN: "中国广州",
    HEL: "芬兰赫尔辛基",
    GUA: "危地马拉危地马拉城",
    ISU: "伊拉克苏莱曼尼亚",
    ORN: "阿尔及利亚奥兰",
    MFE: "美国麦卡伦",
    IST: "土耳其伊斯坦布尔",
    TLV: "以色列特拉维夫",
    GYE: "厄瓜多尔瓜亚基尔",
    HAK: "中国澄迈",
    OUA: "布基纳法索瓦加杜古",
    MRU: "毛里求斯路易港",
    MEM: "美国孟菲斯",
    HAN: "越南河内",
    ITJ: "巴西伊塔雅伊",
    ADB: "土耳其伊兹密尔",
    KBP: "乌克兰基辅",
    MEX: "墨西哥墨西哥城",
    RUN: "法国留尼汪",
    SJW: "中国衡水",
    JOI: "巴西若因维利",
    MIA: "美国迈阿密",
    LIS: "葡萄牙里斯本",
    SGN: "越南胡志明市",
    TUN: "突尼斯突尼斯",
    JDO: "巴西北茹阿泽鲁",
    LHR: "英国伦敦",
    HKG: "中国香港",
    LIM: "秘鲁利马",
    MSP: "美国明尼阿波利斯",
    FIH: "刚果民主共和国金沙萨",
    LUX: "卢森堡卢森堡市",
    MGM: "美国蒙哥马利",
    HYD: "印度海得拉巴",
    MAO: "巴西马瑙斯",
    CAI: "埃及开罗",
    MAD: "西班牙马德里",
    MDE: "哥伦比亚麦德林",
    YUL: "加拿大蒙特利尔",
    ISB: "巴基斯坦伊斯兰堡",
    WDH: "纳米比亚温得和克",
    MAN: "英国曼彻斯特",
    CGK: "印度尼西亚雅加达",
    NQN: "阿根廷内乌肯",
    BNA: "美国纳什维尔",
    ASK: "科特迪瓦亚穆苏克罗",
    EWR: "美国纽瓦克",
    MRS: "法国马赛",
    PTY: "巴拿马巴拿马城",
    JSR: "孟加拉国杰索尔",
    ABJ: "科特迪瓦阿比让",
    MXP: "意大利米兰",
    TNA: "中国淄博",
    ORF: "美国诺福克",
    PBM: "苏里南帕拉马里博",
    EBB: "乌干达坎帕拉",
    OMA: "美国奥马哈",
    POA: "巴西阿雷格里港",
    MSQ: "白俄罗斯明斯克",
    DME: "俄罗斯莫斯科",
    JHB: "马来西亚新山",
    YOW: "加拿大渥太华",
    UIO: "厄瓜多尔基多",
    MUC: "德国慕尼黑",
    PHL: "美国费城",
    KNU: "印度坎普尔",
    PHX: "美国菲尼克斯",
    LCA: "塞浦路斯尼科西亚",
    KHH: "中国台湾高雄",
    REC: "巴西累西腓",
    OSL: "挪威奥斯陆",
    PIT: "美国匹兹堡",
    KHI: "巴基斯坦卡拉奇",
    RAO: "巴西里贝朗普雷图",
    GIG: "巴西里约热内卢",
    PDX: "美国波特兰",
    KTM: "尼泊尔加德满都",
    PMO: "意大利巴勒莫",
    CDG: "法国巴黎",
    QRO: "墨西哥克雷塔罗",
    PRG: "捷克共和国布拉格",
    RIC: "美国里士满",
    CCU: "印度加尔各答",
    SJO: "哥斯达黎加圣何塞",
    SCL: "智利圣地亚哥",
    KEF: "冰岛雷克雅未克",
    SMF: "美国萨克拉门托",
    KJA: "俄罗斯克拉斯诺亚尔斯克",
    KUL: "马来西亚吉隆坡",
    SLC: "美国盐湖城",
    RIX: "拉脱维亚里加",
    SDQ: "多米尼加共和国圣多明各",
    FCO: "意大利罗马",
    SAN: "美国圣迭戈",
    LHE: "巴基斯坦拉合尔",
    SJP: "巴西圣若泽杜里奥普雷图",
    SJC: "美国圣何塞",
    LED: "俄罗斯圣彼得堡",
    PKX: "中国廊坊",
    SJK: "巴西圣若泽杜斯坎普斯",
    GRU: "巴西圣保罗",
    SOF: "保加利亚索非亚",
    YXE: "加拿大萨斯卡通",
    LHW: "中国兰州",
    SEA: "美国西雅图",
    ARN: "瑞典斯德哥尔摩",
    SOD: "巴西索罗卡巴",
    MFM: "中国澳门",
    FSD: "南达科他州苏福尔斯",
    STR: "德国斯图加特",
    STL: "美国圣路易斯",
    TLL: "爱沙尼亚塔林",
    MLE: "马尔代夫马累",
    TGU: "洪都拉斯特古西加尔巴",
    TLH: "美国塔拉哈西",
    TBS: "格鲁吉亚第比利斯",
    MDL: "缅甸曼德勒",
    NVT: "巴西廷博",
    MNL: "菲律宾马尼拉",
    SKG: "希腊塞萨洛尼基",
    UDI: "巴西乌贝兰迪亚",
    YYZ: "加拿大多伦多",
    BOM: "印度孟买",
    TIA: "阿尔巴尼亚地拉那",
    VIX: "巴西维多利亚",
    YVR: "加拿大温哥华",
    NAG: "印度那格浦尔",
    KLD: "俄罗斯联邦特维尔",
    VIE: "奥地利维也纳",
    YWG: "加拿大温尼伯",
    OKA: "日本那霸",
    CAW: "巴西坎波斯多斯戈伊塔卡泽斯",
    DEL: "印度新德里",
    VNO: "立陶宛维尔纽斯",
    SFO: "美国旧金山",
    XAP: "巴西沙佩科",
    WAW: "波兰华沙",
    KIX: "日本大阪",
    KIN: "牙买加金斯敦",
    BGI: "巴巴多斯布里奇敦",
    SVX: "俄罗斯叶卡捷琳堡",
    PAT: "印度巴特那",
    BGR: "美国班戈",
    GND: "格林纳达圣乔治",
    ZAG: "克罗地亚萨格勒布",
    PNH: "柬埔寨金边",
    AUS: "美国奥斯汀",
    STI: "多米尼加共和国圣地亚哥德洛斯卡巴耶罗斯",
    ZRH: "瑞士苏黎世",
    TAO: "中国青岛",
    ABQ: "美国阿尔伯克基",
    LPB: "玻利维亚拉巴斯",
    ICN: "韩国首尔",
    LYS: "法国里昂",
    GDL: "墨西哥瓜达拉哈拉",
    SHA: "中国上海",
    BOD: "法国波尔多",
    SAT: "美国圣安东尼奥",
    SJU: "波多黎各圣胡安",
    SIN: "新加坡",
    CLE: "美国克利夫兰",
    BAQ: "哥伦比亚巴兰基亚",
    SKP: "北马其顿斯科普里",
    URT: "泰国素叻他尼",
    RDU: "美国达勒姆",
    PMW: "巴西帕尔马斯",
    TPE: "中国台北",
    OKC: "美国俄克拉荷马城",
    ARU: "巴西阿拉萨图巴",
    TAS: "乌兹别克斯坦塔什干",
    TPA: "美国坦帕",
    POS: "特立尼达和多巴哥西班牙港",
    ANC: "美国安克雷奇",
    SSA: "巴西萨尔瓦多",
    TSN: "中国天津",
    YHZ: "加拿大哈利法克斯",
    NRT: "日本东京",
    ULN: "蒙古乌兰巴托",
    VTE: "老挝万象",
    KHN: "中国南昌",
    RGN: "缅甸仰光",
    EVN: "亚美尼亚埃里温",
    JOG: "印度尼西亚日惹",
    ZGN: "中国中山",
    CGY: "菲律宾卡加延德奥罗",
    WHU: "中国芜湖",
    HYN: "中国台州",
    COK: "印度科钦",
    DPS: "印度尼西亚登巴萨",
    CNN: "印度坎努尔",
    CLO: "哥伦比亚卡利",
    SZX: "中国深圳",
    KWE: "中国贵阳",
    HGH: "中国绍兴",
    CZX: "中国常州",
    KMG: "中国昆明",
    CNX: "泰国清迈",
    CGO: "中国郑州",
    TYN: "中国阳泉",
    CSX: "中国长沙",
    DLC: "中国大连",
    BHY: "中国北海",
    CKG: "中国重庆",
    HFE: "中国淮南",
    XFN: "中国襄阳",
    XNN: "中国西宁",
    DAD: "越南岘港",
    JXG: "中国嘉兴",
    CRK: "菲律宾塔拉克市",
    PBH: "不丹廷布",
    XIY: "中国宝鸡",
    CTU: "中国成都",
    NQZ: "哈萨克斯坦阿斯塔纳",
    NNG: "中国南宁",
    KCH: "马来西亚古晋",
    AKX: "哈萨克斯坦阿克托别",
    LOCAL: "本地网络"
  };
  var IATA_EN = {
    AMS: "Amsterdam, Netherlands",
    AMM: "Amman, Jordan",
    ADL: "Adelaide, Australia",
    QWJ: "Americana, Brazil",
    ACC: "Accra, Ghana",
    AMD: "Ahmedabad, India",
    IAD: "Ashburn, United States",
    AKL: "Auckland, New Zealand",
    ATH: "Athens, Greece",
    ARI: "Arica, Chile",
    ALG: "Algiers, Algeria",
    ALA: "Almaty, Kazakhstan",
    LLK: "Astara, Azerbaijan",
    ATL: "Atlanta, United States",
    BNE: "Brisbane, Australia",
    BCN: "Barcelona, Spain",
    BGW: "Baghdad, Iraq",
    ASU: "Asunción, Paraguay",
    AAE: "Annaba, Algeria",
    BEG: "Belgrade, Serbia",
    GYD: "Baku, Azerbaijan",
    BLR: "Bangalore, India",
    TNR: "Antananarivo, Madagascar",
    CBR: "Canberra, Australia",
    BEL: "Belém, Brazil",
    TXL: "Berlin, Germany",
    BKK: "Bangkok, Thailand",
    BOS: "Boston, United States",
    CPT: "Cape Town, South Africa",
    CNF: "Belo Horizonte, Brazil",
    BSR: "Basra, Iraq",
    CHC: "Christchurch, New Zealand",
    BEY: "Beirut, Lebanon",
    BUF: "Buffalo, United States",
    BWN: "Bandar Seri Begawan, Brunei",
    BNU: "Blumenau, Brazil",
    GUM: "Hagatna, Guam",
    BTS: "Bratislava, Slovakia",
    BRU: "Brussels, Belgium",
    YYC: "Calgary, Canada",
    BOG: "Bogotá, Colombia",
    DKR: "Dakar, Senegal",
    DMM: "Dammam, Saudi Arabia",
    MEL: "Melbourne, Australia",
    DOH: "Doha, Qatar",
    OTP: "Bucharest, Romania",
    CLT: "Charlotte, United States",
    DAR: "Dar es Salaam, Tanzania",
    BSB: "Brasilia, Brazil",
    BBI: "Bhubaneswar, India",
    ORD: "Chicago, United States",
    EZE: "Buenos Aires, Argentina",
    DXB: "Dubai, United Arab Emirates",
    JIB: "Djibouti City",
    BUD: "Budapest, Hungary",
    CEB: "Cebu, Philippines",
    NOU: "Noumea, New Caledonia",
    PER: "Perth, Australia",
    DUR: "Durban, South Africa",
    KIV: "Chișinău, Moldova",
    CMH: "Columbus, United States",
    CFC: "Cacador, Brazil",
    EBL: "Erbil, Iraq",
    IXC: "Chandigarh, India",
    DFW: "Dallas, United States",
    SYD: "Sydney, Australia",
    CPH: "Copenhagen, Denmark",
    VCP: "Campinas, Brazil",
    CGD: "Changde, China",
    HFA: "Haifa, Israel",
    GBE: "Gaborone, Botswana",
    MAA: "Chennai, India",
    DEN: "Denver, United States",
    ORK: "Cork, Ireland",
    HRE: "Harare, Zimbabwe",
    JED: "Jeddah, Saudi Arabia",
    PPT: "Tahiti, French Polynesia",
    JNB: "Johannesburg, South Africa",
    KWI: "Kuwait City, Kuwait",
    DUB: "Dublin, Ireland",
    DTW: "Detroit, United States",
    COR: "Córdoba, Argentina",
    SUV: "Suva, Fiji",
    DUS: "Düsseldorf, Germany",
    BAH: "Manama, Bahrain",
    KGL: "Kigali, Rwanda",
    CGP: "Chittagong, Bangladesh",
    HNL: "Honolulu, United States",
    CGB: "Cuiaba, Brazil",
    HBA: "Hobart, Australia",
    MCT: "Muscat, Oman",
    CMB: "Colombo, Sri Lanka",
    IAH: "Houston, United States",
    EDI: "Edinburgh, United Kingdom",
    LOS: "Lagos, Nigeria",
    CWB: "Curitiba, Brazil",
    FRA: "Frankfurt, Germany",
    LAD: "Luanda, Angola",
    IND: "Indianapolis, United States",
    DAC: "Dhaka, Bangladesh",
    FLN: "Florianopolis, Brazil",
    NJF: "Najaf, Iraq",
    JAX: "Jacksonville, United States",
    GVA: "Geneva, Switzerland",
    FOR: "Fortaleza, Brazil",
    MPM: "Maputo, Mozambique",
    FUO: "Foshan, China",
    XNH: "Nasiriyah, Iraq",
    MBA: "Mombasa, Kenya",
    MCI: "Kansas City, United States",
    ZDM: "Ramallah",
    GOT: "Gothenburg, Sweden",
    GEO: "Georgetown, Guyana",
    FUK: "Fukuoka, Japan",
    HAM: "Hamburg, Germany",
    LAS: "Las Vegas, United States",
    RUH: "Riyadh, Saudi Arabia",
    NBO: "Nairobi, Kenya",
    GYN: "Goiania, Brazil",
    FOC: "Fuzhou, China",
    LAX: "Los Angeles, United States",
    CAN: "Guangzhou, China",
    HEL: "Helsinki, Finland",
    GUA: "Guatemala City, Guatemala",
    ISU: "Sulaymaniyah, Iraq",
    ORN: "Oran, Algeria",
    MFE: "McAllen, United States",
    IST: "Istanbul, Turkey",
    TLV: "Tel Aviv, Israel",
    GYE: "Guayaquil, Ecuador",
    HAK: "Chengmai, China",
    OUA: "Ouagadougou, Burkina Faso",
    MRU: "Port Louis, Mauritius",
    MEM: "Memphis, United States",
    HAN: "Hanoi, Vietnam",
    ITJ: "Itajai, Brazil",
    ADB: "Izmir, Turkey",
    KBP: "Kyiv, Ukraine",
    MEX: "Mexico City, Mexico",
    RUN: "Réunion, France",
    SJW: "Hengshui, China",
    JOI: "Joinville, Brazil",
    MIA: "Miami, United States",
    LIS: "Lisbon, Portugal",
    SGN: "Ho Chi Minh City, Vietnam",
    TUN: "Tunis, Tunisia",
    JDO: "Juazeiro do Norte, Brazil",
    LHR: "London, United Kingdom",
    HKG: "Hong Kong",
    LIM: "Lima, Peru",
    MSP: "Minneapolis, United States",
    FIH: "Kinshasa, DR Congo",
    LUX: "Luxembourg City, Luxembourg",
    MGM: "Montgomery, United States",
    HYD: "Hyderabad, India",
    MAO: "Manaus, Brazil",
    CAI: "Cairo, Egypt",
    MAD: "Madrid, Spain",
    MDE: "Medellín, Colombia",
    YUL: "Montréal, Canada",
    ISB: "Islamabad, Pakistan",
    WDH: "Windhoek, Namibia",
    MAN: "Manchester, United Kingdom",
    CGK: "Jakarta, Indonesia",
    NQN: "Neuquen, Argentina",
    BNA: "Nashville, United States",
    ASK: "Yamoussoukro, Ivory Coast",
    EWR: "Newark, United States",
    MRS: "Marseille, France",
    PTY: "Panama City, Panama",
    JSR: "Jashore, Bangladesh",
    ABJ: "Abidjan, Ivory Coast",
    MXP: "Milan, Italy",
    TNA: "Zibo, China",
    ORF: "Norfolk, United States",
    PBM: "Paramaribo, Suriname",
    EBB: "Kampala, Uganda",
    OMA: "Omaha, United States",
    POA: "Porto Alegre, Brazil",
    MSQ: "Minsk, Belarus",
    DME: "Moscow, Russia",
    JHB: "Johor Bahru, Malaysia",
    YOW: "Ottawa, Canada",
    UIO: "Quito, Ecuador",
    MUC: "Munich, Germany",
    PHL: "Philadelphia, United States",
    KNU: "Kanpur, India",
    PHX: "Phoenix, United States",
    LCA: "Nicosia, Cyprus",
    KHH: "Kaohsiung City, Taiwan",
    REC: "Recife, Brazil",
    OSL: "Oslo, Norway",
    PIT: "Pittsburgh, United States",
    KHI: "Karachi, Pakistan",
    RAO: "Ribeirao Preto, Brazil",
    GIG: "Rio de Janeiro, Brazil",
    PDX: "Portland, United States",
    KTM: "Kathmandu, Nepal",
    PMO: "Palermo, Italy",
    CDG: "Paris, France",
    QRO: "Queretaro, Mexico",
    PRG: "Prague, Czech Republic",
    RIC: "Richmond, United States",
    CCU: "Kolkata, India",
    SJO: "San José, Costa Rica",
    SCL: "Santiago, Chile",
    KEF: "Reykjavík, Iceland",
    SMF: "Sacramento, United States",
    KJA: "Krasnoyarsk, Russia",
    KUL: "Kuala Lumpur, Malaysia",
    SLC: "Salt Lake City, United States",
    RIX: "Riga, Latvia",
    SDQ: "Santo Domingo, Dominican Republic",
    FCO: "Rome, Italy",
    SAN: "San Diego, United States",
    LHE: "Lahore, Pakistan",
    SJP: "São José do Rio Preto, Brazil",
    SJC: "San Jose, United States",
    LED: "Saint Petersburg, Russia",
    PKX: "Langfang, China",
    SJK: "São José dos Campos, Brazil",
    GRU: "São Paulo, Brazil",
    SOF: "Sofia, Bulgaria",
    YXE: "Saskatoon, Canada",
    LHW: "Lanzhou, China",
    SEA: "Seattle, United States",
    ARN: "Stockholm, Sweden",
    SOD: "Sorocaba, Brazil",
    MFM: "Macau",
    FSD: "Sioux Falls, South Dakota",
    STR: "Stuttgart, Germany",
    STL: "St. Louis, United States",
    TLL: "Tallinn, Estonia",
    MLE: "Male, Maldives",
    TGU: "Tegucigalpa, Honduras",
    TLH: "Tallahassee, United States",
    TBS: "Tbilisi, Georgia",
    MDL: "Mandalay, Myanmar",
    NVT: "Timbo, Brazil",
    MNL: "Manila, Philippines",
    SKG: "Thessaloniki, Greece",
    UDI: "Uberlandia, Brazil",
    YYZ: "Toronto, Canada",
    BOM: "Mumbai, India",
    TIA: "Tirana, Albania",
    VIX: "Vitoria, Brazil",
    YVR: "Vancouver, Canada",
    NAG: "Nagpur, India",
    KLD: "Tver, Russian Federation",
    VIE: "Vienna, Austria",
    YWG: "Winnipeg, Canada",
    OKA: "Naha, Japan",
    CAW: "Campos dos Goytacazes, Brazil",
    DEL: "New Delhi, India",
    VNO: "Vilnius, Lithuania",
    SFO: "San Francisco, United States",
    XAP: "Chapeco, Brazil",
    WAW: "Warsaw, Poland",
    KIX: "Osaka, Japan",
    KIN: "Kingston, Jamaica",
    BGI: "Bridgetown, Barbados",
    SVX: "Yekaterinburg, Russia",
    PAT: "Patna, India",
    BGR: "Bangor, United States",
    GND: "St. George's, Grenada",
    ZAG: "Zagreb, Croatia",
    PNH: "Phnom Penh, Cambodia",
    AUS: "Austin, United States",
    STI: "Santiago de los Caballeros, Dominican Republic",
    ZRH: "Zürich, Switzerland",
    TAO: "Qingdao, China",
    ABQ: "Albuquerque, United States",
    LPB: "La Paz, Bolivia",
    ICN: "Seoul, South Korea",
    LYS: "Lyon, France",
    GDL: "Guadalajara, Mexico",
    SHA: "Shanghai, China",
    BOD: "Bordeaux, France",
    SAT: "San Antonio, United States",
    SJU: "San Juan, Puerto Rico",
    SIN: "Singapore",
    CLE: "Cleveland, United States",
    BAQ: "Barranquilla, Colombia",
    SKP: "Skopje, North Macedonia",
    URT: "Surat Thani, Thailand",
    RDU: "Durham, United States",
    PMW: "Palmas, Brazil",
    TPE: "Taipei",
    OKC: "Oklahoma City, United States",
    ARU: "Aracatuba, Brazil",
    TAS: "Tashkent, Uzbekistan",
    TPA: "Tampa, United States",
    POS: "Port of Spain, Trinidad and Tobago",
    ANC: "Anchorage, United States",
    SSA: "Salvador, Brazil",
    TSN: "Tianjin, China",
    YHZ: "Halifax, Canada",
    NRT: "Tokyo, Japan",
    ULN: "Ulaanbaatar, Mongolia",
    VTE: "Vientiane, Laos",
    KHN: "Nanchang, China",
    RGN: "Yangon, Myanmar",
    EVN: "Yerevan, Armenia",
    JOG: "Yogyakarta, Indonesia",
    ZGN: "Zhongshan, China",
    CGY: "Cagayan de Oro, Philippines",
    WHU: "Wuhu, China",
    HYN: "Taizhou, China",
    COK: "Kochi, India",
    DPS: "Denpasar, Indonesia",
    CNN: "Kannur, India",
    CLO: "Cali, Colombia",
    SZX: "Shenzhen, China",
    KWE: "Guiyang, China",
    HGH: "Shaoxing, China",
    CZX: "Changzhou, China",
    KMG: "Kunming, China",
    CNX: "Chiang Mai, Thailand",
    CGO: "Zhengzhou, China",
    TYN: "Yangquan, China",
    CSX: "Changsha, China",
    DLC: "Dalian, China",
    BHY: "Beihai, China",
    CKG: "Chongqing, China",
    HFE: "Huainan, China",
    XFN: "Xiangyang, China",
    XNN: "Xining, China",
    DAD: "Da Nang, Vietnam",
    JXG: "Jiaxing, China",
    CRK: "Tarlac City, Philippines",
    PBH: "Thimphu, Bhutan",
    XIY: "Baoji, China",
    CTU: "Chengdu, China",
    NQZ: "Astana, Kazakhstan",
    NNG: "Nanning, China",
    KCH: "Kuching, Malaysia",
    AKX: "Aktobe, Kazakhstan",
    LOCAL: "LOCAL"
  };
  var IATA_MAP = {
    zh: IATA_ZH,
    en: IATA_EN
  };

  // src/iata/index.ts
  function lookupIata(colo, locale = "auto", unknownIataText) {
    const effectiveLocale = resolveLocale(locale);
    const table = IATA_MAP[effectiveLocale];
    const normalized = colo.trim().toUpperCase();
    const code = extractIataCode(normalized);
    const found = table[normalized] ?? (code ? table[code] : void 0);
    return found ?? getUnknownIataText(effectiveLocale, unknownIataText);
  }
  function createOfflineIataResolver(customMap) {
    const merged = customMap ? {
      zh: { ...IATA_ZH, ...customMap.zh },
      en: { ...IATA_EN, ...customMap.en }
    } : IATA_MAP;
    return (colo, locale, context) => {
      const table = merged[locale];
      const normalized = colo.trim().toUpperCase();
      const code = extractIataCode(normalized);
      return table[normalized] ?? (code ? table[code] : void 0) ?? context.unknownIataText;
    };
  }
  function enableOfflineIata(customMap) {
    if (customMap) {
      registerOfflineIata({
        zh: { ...IATA_ZH, ...customMap.zh },
        en: { ...IATA_EN, ...customMap.en }
      });
    } else {
      registerOfflineIata(IATA_MAP);
    }
  }

  // src/cdn/cftiw.ts
  registerOfflineIata(IATA_MAP);
  autoRenderTraceElements({ iataMode: "offline", allowHtml: true });

  exports.DEFAULT_IATA_API_BASE_URL = DEFAULT_IATA_API_BASE_URL;
  exports.DEFAULT_TIMEOUT_MS = DEFAULT_TIMEOUT_MS;
  exports.DEFAULT_TRACE_URL = DEFAULT_TRACE_URL;
  exports.IATA_EN = IATA_EN;
  exports.IATA_MAP = IATA_MAP;
  exports.IATA_ZH = IATA_ZH;
  exports.autoRenderTraceElements = autoRenderTraceElements;
  exports.clearRegisteredOfflineIata = clearRegisteredOfflineIata;
  exports.clearTraceCache = clearTraceCache;
  exports.createOfflineIataResolver = createOfflineIataResolver;
  exports.enableOfflineIata = enableOfflineIata;
  exports.extractIataCode = extractIataCode;
  exports.fetchTraceRaw = fetchTraceRaw;
  exports.formatTrace = formatTrace;
  exports.getFormattedTrace = getFormattedTrace;
  exports.getRegisteredOfflineIata = getRegisteredOfflineIata;
  exports.getTraceInfo = getTraceInfo;
  exports.getUnknownIataText = getUnknownIataText;
  exports.lookupIata = lookupIata;
  exports.mountTraceInfo = mountTraceInfo;
  exports.parseTrace = parseTrace;
  exports.registerOfflineIata = registerOfflineIata;
  exports.renderTraceElements = renderTraceElements;
  exports.resolveIata = resolveIata;
  exports.resolveLocale = resolveLocale;

  return exports;

})({});
