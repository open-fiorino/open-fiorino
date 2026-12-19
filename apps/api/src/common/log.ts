/** Longest piece of one value kept in a log line. */
export const LOG_VALUE_MAX = 200;

const UNSAFE = /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu;

/** One value made safe for a log line: control characters escaped, the rest cut to `max` characters. */
export function logValue(v: unknown, max = LOG_VALUE_MAX): string {
  const text = v instanceof Error ? v.message : String(v);
  const chars = Array.from(text);
  const cut = chars.length > max ? chars.slice(0, max).join('') + '…' : text;
  return cut.replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Template tag for every log line: each interpolated value goes through `logValue`. */
export function logLine(parts: TemplateStringsArray, ...values: unknown[]): string {
  return parts.reduce((out, part, i) => out + logValue(values[i - 1]) + part);
}
