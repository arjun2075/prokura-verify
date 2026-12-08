#!/usr/bin/env node
/**
 * TypeScript half of the profile-fixture runner. Reads the same fixture files
 * the Python half reads and prints one JSON document to stdout:
 *
 *   [{"name":"clean-allow.json","ok":true,"codes":[]}, ...]
 *
 * A fixture with a `verify` block also runs verifyNachweis and adds:
 *   "verify": {"ok": false, "exportProof": "ABSENT", "warnings": ["..."]}
 *
 * It calls resolveReceipt and verifyNachweis from verifier/typescript/src/index.ts
 * unmodified. No network, no writes, no process spawning.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveReceipt, verifyNachweis } from "../verifier/typescript/src/index.ts";

const dir = resolve(process.argv[2] ?? "fixtures/profiles");
const names = readdirSync(dir)
  .filter((name) => name.endsWith(".json") && !name.startsWith("README"))
  .sort();

const rows = names.map((name) => {
  const fixture = JSON.parse(readFileSync(join(dir, name), "utf8"));
  const result = resolveReceipt(fixture.export, fixture.receipt_id);
  const row: {
    name: string;
    ok: boolean;
    codes: string[];
    verify?: { ok: boolean; exportProof: string | null; warnings: string[] };
  } = { name, ok: result.ok, codes: result.codes };
  if (fixture.verify) {
    const verified = verifyNachweis(fixture.export, { serverKey: fixture.verify.serverKey });
    row.verify = {
      ok: verified.ok,
      exportProof: verified.exportProof ?? null,
      warnings: verified.warnings,
    };
  }
  return row;
});

console.log(JSON.stringify(rows, null, 2));
