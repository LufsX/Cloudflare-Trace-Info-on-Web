import type { CloudflareTraceData, FormatTraceOptions } from "./types.js";

const DEFAULT_SEPARATOR = " · ";
const TEMPLATE_TOKEN_RE = /\$\{([a-zA-Z0-9_]+)\}/g;

/**
 * Format parsed Cloudflare trace data into a display string.
 *
 * When `options.template` is provided and non-empty, replaces all `${key}` placeholders
 * (including `${iata}`, `${iataCode}`, `${colo}`, `${ip}`, `${loc}`, `${tls}`, `${ts}`, etc.)
 * in a single safe pass. Otherwise builds the default `[COLO]IATA · IP · LOC` output.
 */
export function formatTrace(
  data: CloudflareTraceData,
  options: FormatTraceOptions = {}
): string {
  const { hideIp = false, hideLoc = false, template, separator = DEFAULT_SEPARATOR } = options;

  if (template && template.trim().length > 0) {
    return template
      .replace(TEMPLATE_TOKEN_RE, (_match, key: string) => {
        const value = data[key];
        return value !== undefined ? String(value) : "";
      })
      .trim();
  }

  const coloPrefix = data.colo ? `[${data.colo}]` : "";
  const parts: string[] = [`${coloPrefix}${data.iata ?? ""}`];

  if (!hideIp && data.ip) {
    parts.push(data.ip);
  }

  if (!hideLoc && data.loc) {
    parts.push(data.loc);
  }

  return parts.join(separator).trim();
}
