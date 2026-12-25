import type { TraceLanguageOption, TraceLocale } from "./types.js";

/**
 * Resolve an effective locale (`"zh"` or `"en"`) in an SSR-safe manner.
 */
export function resolveLocale(locale: TraceLanguageOption = "auto"): TraceLocale {
  if (locale && locale !== "auto") {
    return locale.toLowerCase().includes("zh") ? "zh" : "en";
  }

  if (typeof navigator !== "undefined" && typeof navigator.language === "string") {
    return navigator.language.toLowerCase().includes("zh") ? "zh" : "en";
  }

  return "en";
}

/**
 * Return localized fallback text when an IATA code cannot be resolved.
 */
export function getUnknownIataText(locale: TraceLocale, custom?: string): string {
  if (typeof custom === "string") return custom;
  return locale === "zh" ? "未知" : "Unknown";
}
