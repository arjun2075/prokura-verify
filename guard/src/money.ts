const AMOUNT = /^(0|[1-9]\d{0,15})(\.\d{1,2})?$/;
const CANONICAL = /^(0|[1-9]\d{0,15})\.\d{2}$/;

/** Parse a decimal amount into a two-fraction-digit string, or null. Sub-cent values are refused. */
export function canonicalAmount(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (!Number.isInteger(value) && Math.round(value * 100) !== value * 100) return null;
    value = value.toFixed(2);
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (CANONICAL.test(trimmed)) return trimmed;
  if (!AMOUNT.test(trimmed)) return null;
  const [whole, frac = ""] = trimmed.split(".");
  return `${whole}.${(frac + "00").slice(0, 2)}`;
}

/** Amount in cents as a bigint. The input must already be canonical. */
export function cents(amount: string): bigint {
  const [whole, frac] = amount.split(".");
  return BigInt(whole!) * 100n + BigInt(frac!);
}

export function formatCents(n: bigint): string {
  const sign = n < 0n ? "-" : "";
  const v = n < 0n ? -n : n;
  const whole = v / 100n;
  const frac = (v % 100n).toString().padStart(2, "0");
  return `${sign}${whole}.${frac}`;
}

export function addAmounts(a: string, b: string): string {
  return formatCents(cents(a) + cents(b));
}
