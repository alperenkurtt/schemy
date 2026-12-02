const NUMERIC = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|FLOAT|DOUBLE|DECIMAL|U(TINY|SMALL|BIG|HUGE)?INT)/;
const TEMPORAL = /^(DATE|TIMESTAMP)/;

export const isNumericType = (t: string) => NUMERIC.test(t);
export const isTemporalType = (t: string) => TEMPORAL.test(t);

const plain = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function formatNumber(n: number) {
  return plain.format(n);
}

/** 53,265,895 → 53.3M (axes and big numbers). */
export function formatCompact(n: number) {
  return Math.abs(n) < 10_000 ? plain.format(n) : compact.format(n);
}

/** 2023-10-28T00:00:00 → 2023-10-28; keeps the time only when it isn't midnight. */
export function formatTemporal(value: string) {
  const [date, time] = value.split("T");
  if (!time || /^00:00(:00)?(\.0+)?$/.test(time)) return date;
  return `${date} ${time.slice(0, 5)}`;
}

export function formatCell(value: unknown, type = "") {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "string" && isTemporalType(type)) return formatTemporal(value);
  return String(value);
}

export function formatRowCount(n: number) {
  return compact.format(n);
}

/** Result table → CSV text (RFC 4180 quoting). */
export function toCsv(columns: string[], rows: unknown[][]) {
  const quote = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns, ...rows].map((r) => r.map(quote).join(",")).join("\r\n");
}
