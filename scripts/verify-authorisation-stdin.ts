/**
 * Read {doc, serverKey?} on stdin and write the authorisation-evidence report.
 * Used by scripts/check-authorisation-reports.py so both verifiers are compared
 * on the same bytes. serverKey omitted means unpinned.
 */
import { readFileSync } from "node:fs";
import { verifyAuthorisationEvidence } from "../verifier/typescript/src/index.ts";

const msg = JSON.parse(readFileSync(0, "utf8"));
const opts = Object.hasOwn(msg, "serverKey") ? { serverKey: msg.serverKey } : {};
process.stdout.write(JSON.stringify(verifyAuthorisationEvidence(msg.doc, opts)));
