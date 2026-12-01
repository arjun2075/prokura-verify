#!/usr/bin/env node
/**
 * TypeScript half of the profile-fixture runner. Reads the same fixture files
 * the Python half reads and prints one JSON document to stdout:
 *
 *   [{"name":"clean-allow","ok":true,"codes":[]}, ...]
 *
 * It calls resolveReceipt from verifier/typescript/src/index.ts unmodified.
 * No network, no writes, no process spawning.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveReceipt } from "../verifier/typescript/src/index.ts";

const dir = resolve(process.argv[2] ?? "fixtures/profiles");
const names = readdirSync(dir)
  .filter((name) => name.endsWith(".json") && !name.startsWith("README"))
  .sort();

const rows = names.map((name) => {
  const fixture = JSON.parse(readFileSync(join(dir, name), "utf8"));
  const result = resolveReceipt(fixture.export, fixture.receipt_id);
  return { name, ok: result.ok, codes: result.codes };
});

console.log(JSON.stringify(rows, null, 2));
