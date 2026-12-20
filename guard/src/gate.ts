import { extractPayment, payeeAllowed } from "./extract.js";
import { addAmounts, canonicalAmount, cents } from "./money.js";
import type { Decision, GateInput, Mandate, Payee, ToolCall } from "./types.js";

const PLACEHOLDER_PAYEE: Payee = { type: "domain", value: "unknown.invalid" };

function parseTime(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : undefined;
}

function toolAllowed(mandate: Mandate, tool: string): boolean {
  if (mandate.tools.length === 0) return true;
  return mandate.tools.includes(tool) || mandate.tools.includes("*");
}

/**
 * Deterministic, non-LLM mandate check. Every failing rule appends its code
 * once, in a fixed order. Allow only when nothing failed.
 *
 * Official Prokura codes are used where they match: MANDATE_NOT_YET_VALID,
 * MANDATE_EXPIRED, PAYEE_NOT_ALLOWED, CAP_PER_TX_EXCEEDED, CAP_PERIOD_EXCEEDED.
 * TOOL_NOT_ALLOWED, CURRENCY_NOT_ALLOWED and AMOUNT_INVALID are local codes for
 * this wrapper; the offline verifiers check integrity and signatures, not the
 * closed gate list.
 *
 * A tools/call with neither amount nor payee is treated as a non-payment tool:
 * expiry and the tool whitelist still apply, spend rules do not.
 */
export function evaluateMandate(mandate: Mandate, call: ToolCall, state: GateInput): Decision {
  const extracted = extractPayment(call.arguments);
  const payment = extracted.amount !== null || extracted.payee !== null || extracted.currency !== null;
  const amount = extracted.amount ?? "0.00";
  const currency = extracted.currency ?? mandate.currency;
  const payee = extracted.payee ?? PLACEHOLDER_PAYEE;
  const reasons: string[] = [];
  const now = state.now.getTime();

  const validFrom = parseTime(mandate.validFrom);
  if (validFrom !== undefined && now < validFrom) reasons.push("MANDATE_NOT_YET_VALID");

  const expiresAt = parseTime(mandate.expiresAt);
  if (mandate.expiresAt && (expiresAt === undefined || now >= expiresAt)) reasons.push("MANDATE_EXPIRED");

  if (!toolAllowed(mandate, call.tool)) reasons.push("TOOL_NOT_ALLOWED");

  if (payment) {
    if (!extracted.amount) reasons.push("AMOUNT_INVALID");
    else {
      const cap = canonicalAmount(mandate.cap);
      if (!cap || cents(extracted.amount) > cents(cap)) reasons.push("CAP_PER_TX_EXCEEDED");
      if (mandate.periodCap) {
        const period = canonicalAmount(mandate.periodCap);
        const spent = canonicalAmount(state.spentThisPeriod) ?? "0.00";
        if (!period || cents(addAmounts(spent, extracted.amount)) > cents(period)) reasons.push("CAP_PERIOD_EXCEEDED");
      }
    }

    if (extracted.currency && extracted.currency !== mandate.currency) reasons.push("CURRENCY_NOT_ALLOWED");

    if (!extracted.payee || !payeeAllowed(extracted.payee, mandate.payees)) reasons.push("PAYEE_NOT_ALLOWED");
  }

  const unique = [...new Set(reasons)];
  if (unique.length === 0) {
    return { decision: "allow", reasons: ["OK"], amount, currency: payment ? mandate.currency : currency, payee, tool: call.tool };
  }
  return { decision: "deny", reasons: unique, amount, currency, payee, tool: call.tool };
}

export function spentFromRecords(records: Array<Record<string, unknown>>): string {
  let total = "0.00";
  for (const r of records) {
    if (r.decision === "allow" && typeof r.amount === "string" && canonicalAmount(r.amount)) {
      total = addAmounts(total, canonicalAmount(r.amount)!);
    }
  }
  return total;
}
