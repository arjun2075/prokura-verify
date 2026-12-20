/**
 * Nachweis hashing, matching docs/nachweis-format.md §3.2 and §3.4.
 * Kept local so the guard can sign records without importing the verifier package.
 */
import { createHash } from "node:crypto";
import canonicalizeLib from "canonicalize";

const jcs = canonicalizeLib as unknown as (v: unknown) => string | undefined;

export const GENESIS = "0".repeat(64);

export const RECORD_FIELDS = [
  "id", "kind", "refId", "mandateId", "agentId", "principalId", "intentHash",
  "stepUp", "gateState", "rail", "railStatus", "amount", "currency", "payee",
] as const;

export function canonicalize(value: unknown): string {
  const s = jcs(value);
  if (s === undefined) throw new Error("value cannot be canonicalized");
  return s;
}

const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export function recordHash(r: Record<string, unknown>): string {
  const rest: Record<string, unknown> = {};
  for (const k of RECORD_FIELDS) rest[k] = r[k];
  if (r.v === 2) {
    rest.v = 2;
    rest.mandateSeq = r.mandateSeq ?? null;
    rest.mandatePrevHash = r.mandatePrevHash ?? null;
    rest.agentName = r.agentName ?? null;
  }
  return sha256Hex(canonicalize([r.prevHash, r.intent, r.decision, r.reasons, r.railRef, r.createdAt, rest]));
}

export const intentHash = (intent: unknown) => "sha256:" + sha256Hex(canonicalize(intent));
