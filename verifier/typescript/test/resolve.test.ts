// §8: resolving a VAR/1 receipt_id against a Nachweis export.
// The same cases, with the same expected codes, are in verifier/python/tests/test_resolve.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { intentHash, recordHash, resolveReceipt, verifyNachweis } from "../src/index.js";

const SERVER = "did:key:z6MksY9Gi8N1cbigCxWyR53eLdiTUUTaxq2A1c6mZe5Lea4L";
// The execution record of the public allow demo, as quoted on ACP issue #329.
const RID = "3cbb6b2c1031230eb49f3f7169812d2cc9ffd9123ec140287739334bb4136e6b";

const allow = () => JSON.parse(readFileSync(new URL("../../../fixtures/nachweis-demo-allow.json", import.meta.url), "utf8"));
const execution = (d: any) => d.records.find((r: any) => r.hash === RID);
const decision = (d: any) => d.records.find((r: any) => r.id === execution(d).refId);

test("clean allow", () => {
  const r = resolveReceipt(allow(), RID);
  assert.equal(r.ok, true);
  assert.deepEqual(r.codes, []);
  assert.deepEqual(r.record, { id: "01M8C9B7AAHJBZ2CQJ2F708YGN", kind: "execution", hash: "MATCH" });
  assert.deepEqual(r.decision, {
    id: "01M8C9B5F57A16FPSDZP8G8M31", kind: "pay", decision: "allow", reasons: ["OK"], hash: "MATCH",
  });
  assert.deepEqual(r.reached, [{ id: "01M8C9B5F57A16FPSDZP8G8M31", kind: "pay", hash: "MATCH" }]);
  assert.equal(r.intent, "MATCH");
  assert.deepEqual(r.drift, []);
});

test("bare record array", () => {
  assert.equal(resolveReceipt(allow().records, RID).ok, true);
});

test("edited amount", () => {
  const d = allow();
  execution(d).amount = "12.01";
  assert.deepEqual(resolveReceipt(d, RID).codes, ["HASH_MISMATCH", "AMOUNT_DRIFT"]);
});

test("swapped payee", () => {
  const d = allow();
  execution(d).payee.value = "NL00EVIL0000000000";
  assert.deepEqual(resolveReceipt(d, RID).codes, ["HASH_MISMATCH", "PAYEE_DRIFT"]);
});

test("unknown id", () => {
  assert.deepEqual(resolveReceipt(allow(), "0".repeat(64)).codes, ["RECORD_NOT_FOUND"]);
});

test("tampered decision (ACP #329): the decision reached through refId is edited in place", () => {
  const d = allow();
  const dec = decision(d);
  dec.decision = "deny";
  dec.reasons = ["OVER_LIMIT"];
  const r = resolveReceipt(d, RID);
  assert.equal(r.ok, false);
  assert.deepEqual(r.codes, ["REF_HASH_MISMATCH"]);
  assert.equal(r.decision?.hash, "MISMATCH");
  assert.equal(r.decision?.decision, "deny");
  assert.equal(r.reached[0].hash, "MISMATCH");
  assert.equal(verifyNachweis(d, { serverKey: SERVER }).ok, false);
});

test("tampered decision.intent", () => {
  const d = allow();
  decision(d).intent.amount = "999.00";
  assert.deepEqual(resolveReceipt(d, RID).codes, ["REF_HASH_MISMATCH", "INTENT_HASH_MISMATCH"]);
});

test("intent hash is derived, not compared", () => {
  const d = allow();
  const dec = decision(d);
  dec.intent.reference = { note: "edited" };
  dec.hash = recordHash(dec);
  assert.equal(dec.intentHash, execution(d).intentHash);
  assert.notEqual(dec.intentHash, intentHash(dec.intent));
  const r = resolveReceipt(d, RID);
  assert.deepEqual(r.codes, ["INTENT_HASH_MISMATCH"]);
  assert.equal(r.intent, "MISMATCH");
  assert.deepEqual(r.drift, []); // drift is not judged against an intent that did not match
});

test("a re-hashed forgery needs the signature check", () => {
  // Recomputation alone cannot catch a record rewritten together with its own hash.
  // The server signature can: verifyNachweis with the pinned key rejects it.
  const d = allow();
  const dec = decision(d);
  dec.decision = "deny";
  dec.reasons = ["OVER_LIMIT"];
  dec.hash = recordHash(dec);
  const r = resolveReceipt(d, RID);
  assert.equal(r.ok, true);
  assert.equal(r.decision?.decision, "deny");
  assert.equal(verifyNachweis(d, { serverKey: SERVER }).ok, false);
});

test("drift layer can be switched off", () => {
  const d = allow();
  execution(d).amount = "12.01";
  const r = resolveReceipt(d, RID, { drift: false });
  assert.deepEqual(r.codes, ["HASH_MISMATCH"]);
  assert.equal(r.drift, "NOT_CHECKED");
});

test("ref missing", () => {
  const d = allow();
  const ref = execution(d).refId;
  d.records = d.records.filter((r: any) => r.id !== ref);
  assert.deepEqual(resolveReceipt(d, RID).codes, ["REF_MISSING"]);
});

test("duplicate decision id is ambiguous", () => {
  const d = allow();
  const forged = structuredClone(decision(d));
  forged.decision = "deny";
  forged.hash = recordHash(forged);
  d.records.unshift(forged);
  assert.deepEqual(resolveReceipt(d, RID).codes, ["AMBIGUOUS_REF"]);
});

test("duplicate receipt id is ambiguous", () => {
  const d = allow();
  d.records.push(structuredClone(execution(d)));
  assert.deepEqual(resolveReceipt(d, RID).codes, ["AMBIGUOUS_RECORD"]);
});

test("further refs are recomputed, or reported as external", () => {
  const d = allow();
  const dec = decision(d);
  const check = d.records.find((r: any) => r.kind === "check" && r.decision === "allow");
  dec.refId = check.id;
  dec.hash = recordHash(dec);
  let r = resolveReceipt(d, RID);
  assert.deepEqual(r.reached.map((x) => x.hash), ["MATCH", "MATCH"]);
  assert.equal(r.ok, true);
  check.reasons = ["EDITED"];
  assert.deepEqual(resolveReceipt(d, RID).codes, ["REF_HASH_MISMATCH"]);
  dec.refId = "01NOTINTHISEXPORT0000000000";
  dec.hash = recordHash(dec);
  r = resolveReceipt(d, RID);
  assert.deepEqual(r.reached.at(-1), { id: "01NOTINTHISEXPORT0000000000", kind: null, hash: "EXTERNAL" });
  assert.equal(r.ok, true);
});

test("id of a decision record", () => {
  const d = allow();
  assert.deepEqual(resolveReceipt(d, decision(d).hash).codes, ["UNEXPECTED_KIND", "REF_MISSING"]);
});

const refusals: [unknown, unknown, string][] = [
  [{ records: [] }, RID, "NO_RECORDS"],
  [null, RID, "NO_RECORDS"],
  ["allow", "ABC", "INVALID_RECEIPT_ID"],
  ["allow", RID.toUpperCase(), "INVALID_RECEIPT_ID"],
  ["allow", null, "INVALID_RECEIPT_ID"],
  // parity with the Python port after the \Z fix: a trailing newline is a refusal, not a lookup (SEP #329 / prokura-verify#17)
  ["allow", RID + "\n", "INVALID_RECEIPT_ID"],
  ["allow", RID + "\r\n", "INVALID_RECEIPT_ID"],
];
for (const [doc, rid, code] of refusals) {
  test(`input refusal: ${code} (${String(rid).slice(0, 8)})`, () => {
    assert.deepEqual(resolveReceipt(doc === "allow" ? allow() : doc, rid).codes, [code]);
  });
}

// --- Issue #17 follow-ups: "intent": null (§8.3) and a refId that is not a decision (§8.2) ---

const EVENT_KINDS = ["approval", "rejection", "execution", "rail_status", "revocation", "delegation", "expiry"];

const profile = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../fixtures/profiles/${name}`, import.meta.url), "utf8"));

test("execution \"intent\": null is absent", () => {
  // §2: null is the absence form, so an execution with "intent": null carries no own intent copy.
  const f = profile("execution-intent-null.json");
  const ex = f.export.records.find((r: any) => r.hash === f.receipt_id);
  assert.ok(Object.hasOwn(ex, "intent") && ex.intent === null);
  assert.equal(ex.intentHash, decision(allow()).intentHash);
  const r = resolveReceipt(f.export, f.receipt_id);
  assert.equal(r.ok, true);
  assert.deepEqual(r.codes, []);
  assert.equal(r.intent, "MATCH");
  assert.deepEqual(r.drift, []);
  assert.equal(r.record?.hash, "MATCH");
});

test("execution without an intent key is absent too", () => {
  const d = allow();
  const ex = execution(d);
  delete ex.intent;
  ex.hash = recordHash(ex);
  const r = resolveReceipt(d, ex.hash);
  assert.equal(r.ok, true);
  assert.equal(r.intent, "MATCH");
});

test("execution \"intent\": null still checks the stored intent hashes", () => {
  // Treating null as absent does not skip the execution's stored intentHash.
  const f = profile("execution-intent-null.json");
  const ex = f.export.records.find((r: any) => r.hash === f.receipt_id);
  ex.intentHash = "sha256:" + "0".repeat(64);
  ex.hash = recordHash(ex);
  const r = resolveReceipt(f.export, ex.hash);
  assert.deepEqual(r.codes, ["INTENT_HASH_MISMATCH"]);
  assert.equal(r.intent, "MISMATCH");
});

for (const bad of ["edited", [], 1] as unknown[]) {
  test(`execution intent that is not an object or null still mismatches: ${JSON.stringify(bad)}`, () => {
    const d = allow();
    const ex = execution(d);
    ex.intent = structuredClone(ex.intent);
    ex.intent.amount = "999.00";
    if (bad !== "edited") ex.intent = bad;
    ex.hash = recordHash(ex);
    assert.deepEqual(resolveReceipt(d, ex.hash).codes, ["INTENT_HASH_MISMATCH"]);
  });
}

test("a check record is a decision", () => {
  const d = allow();
  const check = d.records.find((r: any) => r.kind === "check" && r.decision === "allow");
  const ex = execution(d);
  ex.refId = check.id;
  ex.hash = recordHash(ex);
  assert.ok(!resolveReceipt(d, ex.hash).codes.includes("UNEXPECTED_REF_KIND"));
});

test("ref to a copy of the execution is UNEXPECTED_REF_KIND", () => {
  // EslaM-X's probe on #17: this used to resolve ok with decision.kind "execution".
  const f = profile("ref-not-decision.json");
  const r = resolveReceipt(f.export, f.receipt_id);
  assert.equal(r.ok, false);
  assert.deepEqual(r.codes, ["UNEXPECTED_REF_KIND"]);
  assert.equal(r.decision?.kind, "execution");
  assert.equal(r.record?.hash, "MATCH");
  assert.equal(r.reached[0].hash, "MATCH");
});

for (const kind of EVENT_KINDS) {
  test(`ref to an event kind is UNEXPECTED_REF_KIND: ${kind}`, () => {
    const d = allow();
    const target = structuredClone(decision(d));
    target.id = "01M8C9B7ZZTARGETNOTDECISION";
    target.kind = kind;
    target.hash = recordHash(target);
    d.records.push(target);
    const ex = execution(d);
    ex.refId = target.id;
    ex.hash = recordHash(ex);
    const r = resolveReceipt(d, ex.hash);
    assert.equal(r.ok, false);
    assert.deepEqual(r.codes, ["UNEXPECTED_REF_KIND"]);
  });
}

test("UNEXPECTED_REF_KIND comes before REF_HASH_MISMATCH", () => {
  const d = allow();
  const target = structuredClone(execution(d));
  target.id = "01M8C9B7ZZCOPYOFEXECUTION0";
  target.hash = recordHash(target);
  target.railStatus = "edited";
  d.records.push(target);
  const ex = execution(d);
  ex.refId = target.id;
  ex.hash = recordHash(ex);
  assert.deepEqual(resolveReceipt(d, ex.hash).codes, ["UNEXPECTED_REF_KIND", "REF_HASH_MISMATCH"]);
});

test("later refs are not checked for kind", () => {
  // §8.2 checks the record the execution's refId names; further refs are only recomputed.
  const d = allow();
  const dec = decision(d);
  const later = structuredClone(execution(d));
  later.id = "01M8C9B7ZZLATEREVENTRECORD0";
  later.refId = null;
  later.hash = recordHash(later);
  d.records.push(later);
  dec.refId = later.id;
  dec.hash = recordHash(dec);
  const r = resolveReceipt(d, RID);
  assert.equal(r.ok, true);
  assert.deepEqual(r.codes, []);
  assert.deepEqual(r.reached.map((x) => x.kind), ["pay", "execution"]);
});
