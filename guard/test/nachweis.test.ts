import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLocalGuard } from "../src/guard.ts";

const tsCli = fileURLToPath(new URL("../../verifier/typescript/src/cli.ts", import.meta.url));

import type { Mandate } from "../src/types.ts";

function verifyTs(file: string, serverKey: string) {
  return spawnSync(process.execPath, ["--import", "tsx", tsCli, file, "--server-key", serverKey, "--json"], { encoding: "utf8" });
}

const mandate: Mandate = {
  cap: "50.00",
  currency: "EUR",
  payees: ["stripe.com", "mollie.com"],
  tools: ["create_refund", "pay_invoice"],
  mandateId: "01GUARDMANDATE000000000001",
  purpose: "software",
  rail: "local",
};

function tempDir() {
  return mkdtempSync(join(tmpdir(), "prokura-guard-"));
}

test("ALLOW and DENY records verify offline with prokura-verify", () => {
  const dir = tempDir();
  const nachweisPath = join(dir, "nachweis.json");
  const keyFile = join(dir, "keys.json");
  const guard = openLocalGuard({ mandate, nachweisPath, keyFile });

  const allow = guard.decide({
    tool: "create_refund",
    arguments: { amount: "12.00", currency: "EUR", payee: "stripe.com" },
  });
  const deny = guard.decide({
    tool: "pay_invoice",
    arguments: { amount: "80.00", currency: "EUR", payee: "evil.example" },
  });

  assert.equal(allow.decision, "allow");
  assert.equal(deny.decision, "deny");
  assert.ok(deny.reasons.includes("CAP_PER_TX_EXCEEDED"));
  assert.ok(deny.reasons.includes("PAYEE_NOT_ALLOWED"));

  const doc = JSON.parse(readFileSync(nachweisPath, "utf8"));
  assert.equal(doc.records.length, 2);
  assert.equal(doc.records[0].decision, "allow");
  assert.equal(doc.records[1].decision, "deny");
  assert.equal(doc.records[1].prevHash, doc.records[0].hash);

  const ts = verifyTs(nachweisPath, guard.serverDid);
  assert.equal(ts.status, 0, ts.stdout + ts.stderr);
  const report = JSON.parse(ts.stdout);
  assert.equal(report.ok, true, JSON.stringify(report, null, 2));
  assert.equal(report.exportProof, "OK");
  assert.equal(report.verdict, "verified");
  for (const rec of report.records) {
    assert.equal(rec.hash, "OK");
    assert.equal(rec.signature, "OK");
    assert.equal(rec.intentHash, "OK");
    assert.equal(rec.agentSignature, "OK");
    assert.equal(rec.agentIsCredentialSubject, "OK");
    assert.match(String(rec.mandateLink), /^OK/);
  }
});

test("Python verifier accepts the same local Nachweis", () => {
  const dir = tempDir();
  const nachweisPath = join(dir, "nachweis.json");
  const keyFile = join(dir, "keys.json");
  const guard = openLocalGuard({ mandate, nachweisPath, keyFile });
  guard.decide({
    tool: "create_refund",
    arguments: { amount: "9.00", currency: "EUR", payee: "mollie.com" },
  });
  const py = spawnSync(
    "python3",
    ["-m", "prokura_verify", nachweisPath, "--server-key", guard.serverDid],
    { encoding: "utf8" },
  );
  assert.equal(py.status, 0, py.stdout + py.stderr);
  assert.match(py.stdout, /VERIFIED/);
});
