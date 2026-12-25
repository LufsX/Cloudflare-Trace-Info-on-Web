import { registerOfflineIata } from "../core/iata-registry.js";
import { getUnknownIataText, resolveLocale } from "../core/locale.js";
import { extractIataCode } from "../core/parse.js";
import type {
  IataDictionary,
  IataResolver,
  TraceLanguageOption,
} from "../core/types.js";
import { IATA_EN, IATA_MAP, IATA_ZH } from "./data.js";

export { IATA_EN, IATA_MAP, IATA_ZH };

/**
 * Synchronously look up an IATA region name from the built-in offline dictionary.
 */
export function lookupIata(
  colo: string,
  locale: TraceLanguageOption = "auto",
  unknownIataText?: string
): string {
  const effectiveLocale = resolveLocale(locale);
  const table = IATA_MAP[effectiveLocale];
  const normalized = colo.trim().toUpperCase();
  const code = extractIataCode(normalized);
  const found = table[normalized] ?? (code ? table[code] : undefined);
  return found ?? getUnknownIataText(effectiveLocale, unknownIataText);
}

/**
 * Create an offline `IataResolver` function suitable for `options.iataMode`.
 * Optionally accepts custom overrides merged on top of the built-in IATA dictionary.
 */
export function createOfflineIataResolver(
  customMap?: Partial<IataDictionary>
): IataResolver {
  const merged: IataDictionary = customMap
    ? {
        zh: { ...IATA_ZH, ...customMap.zh },
        en: { ...IATA_EN, ...customMap.en },
      }
    : IATA_MAP;

  return (colo, locale, context) => {
    const table = merged[locale];
    const normalized = colo.trim().toUpperCase();
    const code = extractIataCode(normalized);
    return table[normalized] ?? (code ? table[code] : undefined) ?? context.unknownIataText;
  };
}

/**
 * Register the built-in offline IATA dictionary globally so that `iataMode: "offline"`
 * works across all components, Web Components, and hooks without passing `iataMap` each time.
 */
export function enableOfflineIata(customMap?: Partial<IataDictionary>): void {
  if (customMap) {
    registerOfflineIata({
      zh: { ...IATA_ZH, ...customMap.zh },
      en: { ...IATA_EN, ...customMap.en },
    });
  } else {
    registerOfflineIata(IATA_MAP);
  }
}
