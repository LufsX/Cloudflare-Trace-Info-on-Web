import type { CloudflareTraceRaw } from "./types.js";

/**
 * Parse raw text returned by Cloudflare's `/cdn-cgi/trace` endpoint into a key-value record.
 * Splits each line on the first `=` so values containing `=` (such as User-Agent strings) are preserved.
 */
export function parseTrace(rawText: string): CloudflareTraceRaw {
  const result: CloudflareTraceRaw = {};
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

/**
 * Extract the lookup IATA code from Cloudflare's `colo` field.
 * Examples:
 * - `"SJC-PIG"` -> `"SJC"`
 * - `"LHR"` -> `"LHR"`
 * - `"LOCAL"` -> `"LOCAL"`
 */
export function extractIataCode(colo?: string): string {
  if (!colo) return "";
  const normalized = colo.trim().toUpperCase();
  if (!normalized) return "";
  if (normalized === "LOCAL") return "LOCAL";
  const dashIndex = normalized.indexOf("-");
  const base = dashIndex > 0 ? normalized.slice(0, dashIndex) : normalized;
  return base.slice(0, 3);
}
