import { canonicalAmount } from "./money.js";
import type { Payee } from "./types.js";

const DOMAIN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function firstString(obj: Record<string, unknown>, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

function hostOf(value: string): string | undefined {
  const lower = value.trim().toLowerCase();
  if (DOMAIN.test(lower)) return lower;
  try {
    const url = new URL(lower.includes("://") ? lower : `https://${lower}`);
    const host = url.hostname.toLowerCase();
    return DOMAIN.test(host) ? host : undefined;
  } catch {
    return undefined;
  }
}

function payeeFromUnknown(value: unknown): Payee | undefined {
  if (typeof value === "string") {
    const compact = value.replace(/\s+/g, "").toUpperCase();
    if (IBAN.test(compact)) return { type: "iban", value: compact };
    const email = value.includes("@") ? value.split("@").pop() : undefined;
    const host = hostOf(email ?? value);
    return host ? { type: "domain", value: host } : undefined;
  }
  const obj = asRecord(value);
  if (!obj) return undefined;
  if (obj.type === "iban" && typeof obj.value === "string") {
    const compact = obj.value.replace(/\s+/g, "").toUpperCase();
    return IBAN.test(compact) ? { type: "iban", value: compact, ...(typeof obj.name === "string" ? { name: obj.name } : {}) } : undefined;
  }
  const raw = typeof obj.value === "string" ? obj.value : firstString(obj, ["domain", "host", "url", "email"]);
  if (!raw) return undefined;
  const host = hostOf(raw.includes("@") ? (raw.split("@").pop() ?? raw) : raw);
  return host ? { type: "domain", value: host, ...(typeof obj.name === "string" ? { name: obj.name } : {}) } : undefined;
}

/** Pull amount, currency and payee out of common MCP / payment-tool argument shapes. */
export function extractPayment(args: Record<string, unknown>): {
  amount: string | null;
  currency: string | null;
  payee: Payee | null;
} {
  const nestedAmount = asRecord(args.amount);
  const amount =
    canonicalAmount(args.amount) ??
    canonicalAmount(args.value) ??
    (typeof args.amount_cents === "number" && Number.isInteger(args.amount_cents)
      ? canonicalAmount((args.amount_cents / 100).toFixed(2))
      : null) ??
    (nestedAmount ? canonicalAmount(nestedAmount.value) ?? canonicalAmount(nestedAmount.amount) : null);

  const currencyRaw =
    firstString(args, ["currency", "currency_code", "currencyCode"]) ??
    (nestedAmount ? firstString(nestedAmount, ["currency", "currency_code", "currencyCode"]) : undefined);
  const currency = currencyRaw && /^[A-Za-z]{3,5}$/.test(currencyRaw) ? currencyRaw.toUpperCase() : null;

  const payee =
    payeeFromUnknown(args.payee) ??
    payeeFromUnknown(args.destination) ??
    payeeFromUnknown(args.merchant) ??
    payeeFromUnknown(args.domain) ??
    payeeFromUnknown(args.to) ??
    payeeFromUnknown(args.recipient) ??
    null;

  return { amount, currency, payee };
}

/** Domain payee matches an allowed domain or a subdomain of it (Nachweis §2.3). IBAN must be identical. */
export function payeeAllowed(payee: Payee, allowed: string[]): boolean {
  const needles = allowed.map((p) => p.trim()).filter(Boolean);
  if (payee.type === "iban") {
    return needles.some((n) => n.replace(/\s+/g, "").toUpperCase() === payee.value);
  }
  return needles.some((n) => {
    const domain = n.toLowerCase();
    return payee.value === domain || payee.value.endsWith("." + domain);
  });
}
