import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseArgv } from "../src/args.ts";

test("CLI flags parse the documented wrap invocation", () => {
  const cfg = parseArgv([
    "--cap", "50",
    "--currency", "EUR",
    "--payees", "stripe.com,mollie.com",
    "--tools", "create_refund,pay_invoice",
    "--",
    "node", "server.js",
  ]);
  assert.equal(cfg.mandate.cap, "50.00");
  assert.equal(cfg.mandate.currency, "EUR");
  assert.deepEqual(cfg.mandate.payees, ["stripe.com", "mollie.com"]);
  assert.deepEqual(cfg.mandate.tools, ["create_refund", "pay_invoice"]);
  assert.equal(cfg.command, "node");
  assert.deepEqual(cfg.args, ["server.js"]);
});

test("config file is loaded and CLI flags override it", () => {
  const dir = mkdtempSync(join(tmpdir(), "prokura-guard-args-"));
  const file = join(dir, "guard.json");
  writeFileSync(file, JSON.stringify({
    cap: "10.00",
    currency: "USD",
    payees: ["paypal.com"],
    tools: ["refund"],
    command: ["python", "server.py"],
  }));
  const cfg = parseArgv(["--config", file, "--cap", "40", "--currency", "EUR"]);
  assert.equal(cfg.mandate.cap, "40.00");
  assert.equal(cfg.mandate.currency, "EUR");
  assert.deepEqual(cfg.mandate.payees, ["paypal.com"]);
  assert.equal(cfg.command, "python");
});
