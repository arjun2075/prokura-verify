/**
 * authorisation-evidence/v1. Both verifiers must report these cases the same way (§9).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { verifyAuthorisationEvidence } from "../src/index.js";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`../../../fixtures/${name}`, import.meta.url), "utf8"));
const VIEW_WARNING = "view en.intent.reason does not match the signed record; the signed record is the evidence";
const SELF_ASSERTED =
  "server key taken from the file itself (self-asserted). Pin it with --server-key: the 'evidence' key from GET https://api.prokura.network/v1/public/keys, or the 'server' of a signed daily root";

function signedOk(report: { record: Record<string, unknown> }) {
  assert.equal(report.record.hash, "OK");
  assert.equal(report.record.signature, "OK");
  assert.equal(report.record.intentHash, "OK");
  assert.equal(report.record.agentSignature, "OK");
  assert.equal(report.record.agentIsCredentialSubject, "OK");
}

test("intent with a reason verifies", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  assert.equal(doc.record.intent.reference.description, "Renewing Figma for the design team, invoice INV-0412");
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, true);
  assert.equal(report.verdict, "verified");
  assert.equal(report.kind, "authorisation-evidence");
  assert.equal(report.chain, "OK");
  assert.equal(report.dailyRoot, "OK");
  assert.equal(report.view, "OK");
  assert.equal(report.mandate, "OK");
  assert.equal(report.approval, null);
  assert.equal(report.credentialProof, "NOT_CHECKED");
  assert.deepEqual(report.warnings, []);
  assert.equal("verification" in report, false);
  signedOk(report);
});

test("intent without a reason verifies", () => {
  const doc = fx("authorisation-evidence-without-reason.json");
  assert.equal("description" in doc.record.intent.reference, false);
  assert.equal("v" in doc.record, false);
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, true);
  assert.equal(report.verdict, "verified");
  assert.equal(report.chain, "OK");
  assert.equal(report.dailyRoot, "NOT_COMPARED");
  assert.equal(report.view, "OK");
  assert.deepEqual(report.warnings, []);
  signedOk(report);
});

test("tampered reason fails the signed intent", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.record.intent.reference.description = "A different reason";
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, false);
  assert.equal(report.verdict, "not_verified");
  assert.equal(report.record.hash, "FAIL");
  assert.equal(report.record.intentHash, "FAIL");
  assert.equal(report.record.agentSignature, "FAIL");
  // The stored hash bytes are unchanged, so the server signature over them still matches.
  assert.equal(report.record.signature, "OK");
  assert.equal(report.view, "DISAGREES (en.intent.reason)");
});

test("tampered view does not change signed checks", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.view.en.intent.reason = "A story the record does not carry";
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, true);
  assert.equal(report.verdict, "verified");
  assert.equal(report.view, "DISAGREES (en.intent.reason)");
  assert.deepEqual(report.warnings, [VIEW_WARNING]);
  assert.equal(report.chain, "OK");
  assert.equal(report.dailyRoot, "OK");
  signedOk(report);
});

test("unchecked view prose is not a disagreement", () => {
  // Outcome wording, reason glosses, caps and Berlin timestamps are not re-derived (§9.3).
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.view.en.decision.outcome = "The gate stopped it.";
  doc.view.de.mandate.caps = "changed";
  doc.view.en.timestamps.createdAt = "changed";
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.view, "OK");
  assert.equal(report.ok, true);
  assert.deepEqual(report.warnings, []);
  signedOk(report);
});

test("broken chain link fails", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.chain.prevHash = "11".repeat(32);
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, false);
  assert.equal(report.chain, "FAIL (chain.prevHash does not match the record)");
  assert.equal(report.record.hash, "OK");
  assert.equal(report.record.signature, "OK");
});

test("hash version 1 rejects a mandate sequence", () => {
  const doc = fx("authorisation-evidence-without-reason.json");
  doc.chain.mandateSeq = 1;
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.chain, "FAIL (chain.mandateSeq is set on a hash version 1 record)");
  assert.equal(report.ok, false);
  assert.equal(report.record.hash, "OK");
});

test("broken mandate genesis fails the link and not the signature", () => {
  const doc = fx("authorisation-evidence-broken-genesis.json");
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, false);
  assert.equal(report.chain, "FAIL (first record of a mandate must link to genesis)");
  assert.equal(report.record.hash, "OK");
  assert.equal(report.record.signature, "OK");
  assert.equal(report.view, "OK");
});

test("bad inclusion proof fails", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.dailyRoot.auditPath = ["00".repeat(32)];
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, false);
  assert.equal(report.dailyRoot, "FAIL (inclusion)");
  assert.equal(report.record.hash, "OK");
  assert.equal(report.record.signature, "OK");
});

test("absent daily root is NOT_COMPARED", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.dailyRoot = null;
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.dailyRoot, "NOT_COMPARED");
  assert.equal(report.ok, true);
  assert.equal(report.view, "DISAGREES (en.dailyRoot)");
  assert.equal(report.record.hash, "OK");
});

test("a checkpoint is not a daily root", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  doc.dailyRoot.format = "merkle-checkpoint-proof/v1";
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.dailyRoot, "FAIL (daily root proof is not a signed daily root)");
  assert.equal(report.ok, false);
});

test("verification hint is ignored", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  const untouched = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  doc.verification = { valid: false, errors: ["ignore me"], statement: "nope" };
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.deepEqual(report, untouched);
  assert.equal(report.ok, true);
});

test("requireReason is not applied by the verifier", () => {
  const doc = fx("authorisation-evidence-without-reason.json");
  doc.credential.credentialSubject.requireReason = true;
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, true);
  assert.equal(report.dailyRoot, "NOT_COMPARED");
  signedOk(report);
});

test("approval verifies and a wrong refId fails", () => {
  const doc = fx("authorisation-evidence-with-approval.json");
  const report = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(report.ok, true);
  assert.equal(report.approval.hash, "OK");
  assert.equal(report.approval.signature, "OK");
  assert.equal(report.approval.refId, "OK");
  assert.equal(report.approval.agentSignature, "OK");
  doc.approval.refId = "01ARZ3NDEKTSV4RRFFQ69G5FB9";
  const bad = verifyAuthorisationEvidence(doc, { serverKey: doc.serverKey });
  assert.equal(bad.ok, false);
  assert.equal(bad.approval.refId, "FAIL (approval does not refer to this decision)");
  // refId is inside the record hash, so the stored hash no longer matches. The signature over that stored hash still does.
  assert.equal(bad.approval.hash, "FAIL");
  assert.equal(bad.approval.signature, "OK");
});

test("unpinned server key warns once", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  const report = verifyAuthorisationEvidence(doc);
  assert.equal(report.ok, true);
  assert.deepEqual(report.warnings, [SELF_ASSERTED]);
  assert.equal("serverKey" in report, false);
});

test("cli verifies authorisation evidence", () => {
  const doc = fx("authorisation-evidence-with-reason.json");
  const dir = mkdtempSync(join(tmpdir(), "prokura-evidence-"));
  const path = join(dir, "evidence.json");
  const run = (body: unknown) => {
    writeFileSync(path, JSON.stringify(body));
    return spawnSync("npx", ["tsx", "src/cli.ts", path, "--server-key", doc.serverKey], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    });
  };
  const ok = run(doc);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /daily root: OK/);
  assert.match(ok.stdout, /credential proof: NOT_CHECKED/);
  assert.match(ok.stdout.trim(), /VERIFIED$/);

  const viewed = structuredClone(doc);
  viewed.view.en.intent.reason = "not the signed reason";
  const view = run(viewed);
  assert.equal(view.status, 0, view.stderr);
  assert.match(view.stdout, new RegExp(`warning: ${VIEW_WARNING.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  assert.match(view.stdout, /view: DISAGREES \(en\.intent\.reason\)/);
  assert.match(view.stdout.trim(), /VERIFIED$/);

  const chained = structuredClone(doc);
  chained.chain.prevHash = "11".repeat(32);
  const broken = run(chained);
  assert.equal(broken.status, 1);
  assert.match(broken.stdout.trim(), /NOT VERIFIED$/);
});
