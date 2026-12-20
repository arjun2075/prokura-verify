import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateMandate } from "../src/gate.ts";
import type { Mandate } from "../src/types.ts";

const mandate: Mandate = {
  cap: "50.00",
  currency: "EUR",
  payees: ["stripe.com", "mollie.com"],
  tools: ["create_refund", "pay_invoice"],
  expiresAt: "2026-12-31T23:59:59.000Z",
  mandateId: "M1",
  purpose: "software",
  rail: "local",
};

const now = new Date("2026-12-20T12:00:00.000Z");
const state = { now, spentThisPeriod: "0.00" };

test("allow when cap, currency, payee, tool and expiry all pass", () => {
  const d = evaluateMandate(mandate, {
    tool: "create_refund",
    arguments: { amount: "12.00", currency: "EUR", payee: "stripe.com" },
  }, state);
  assert.equal(d.decision, "allow");
  assert.deepEqual(d.reasons, ["OK"]);
});

test("deny CAP_PER_TX_EXCEEDED above the cap", () => {
  const d = evaluateMandate(mandate, {
    tool: "pay_invoice",
    arguments: { amount: "50.01", currency: "EUR", payee: "mollie.com" },
  }, state);
  assert.equal(d.decision, "deny");
  assert.deepEqual(d.reasons, ["CAP_PER_TX_EXCEEDED"]);
});

test("deny PAYEE_NOT_ALLOWED and TOOL_NOT_ALLOWED together", () => {
  const d = evaluateMandate(mandate, {
    tool: "wire_funds",
    arguments: { amount: "10.00", currency: "EUR", payee: "evil.example" },
  }, state);
  assert.equal(d.decision, "deny");
  assert.deepEqual(d.reasons, ["TOOL_NOT_ALLOWED", "PAYEE_NOT_ALLOWED"]);
});

test("deny CURRENCY_NOT_ALLOWED", () => {
  const d = evaluateMandate(mandate, {
    tool: "create_refund",
    arguments: { amount: "10.00", currency: "USD", payee: "stripe.com" },
  }, state);
  assert.deepEqual(d.reasons, ["CURRENCY_NOT_ALLOWED"]);
});

test("deny MANDATE_EXPIRED at validUntil", () => {
  const d = evaluateMandate(mandate, {
    tool: "create_refund",
    arguments: { amount: "10.00", currency: "EUR", payee: "api.stripe.com" },
  }, { now: new Date("2026-12-31T23:59:59.000Z"), spentThisPeriod: "0.00" });
  assert.deepEqual(d.reasons, ["MANDATE_EXPIRED"]);
});

test("subdomain of an allowed payee matches", () => {
  const d = evaluateMandate(mandate, {
    tool: "create_refund",
    arguments: { amount: "1.00", currency: "EUR", payee: { type: "domain", value: "api.stripe.com" } },
  }, state);
  assert.equal(d.decision, "allow");
});

test("period cap counts previous ALLOW spend", () => {
  const d = evaluateMandate({ ...mandate, periodCap: "20.00" }, {
    tool: "pay_invoice",
    arguments: { amount: "10.00", currency: "EUR", payee: "stripe.com" },
  }, { now, spentThisPeriod: "15.00" });
  assert.deepEqual(d.reasons, ["CAP_PERIOD_EXCEEDED"]);
});

test("non-payment tool on the whitelist is allowed without amount", () => {
  const d = evaluateMandate({ ...mandate, tools: ["list_invoices"] }, {
    tool: "list_invoices",
    arguments: {},
  }, state);
  assert.equal(d.decision, "allow");
});
