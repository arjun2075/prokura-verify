import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { canonicalize, GENESIS, intentHash, recordHash } from "./hash.js";
import { loadPrivateKey, signBytes, signHash } from "./keys.js";
import { nonce, ulid } from "./ulid.js";
import type { Decision, GuardKeys, Mandate, NachweisExport, NachweisRecord } from "./types.js";

const NOTE =
  "LOCAL prokura-guard Nachweis signed with a throwaway key on this machine. Not issued by Prokura. Verify with prokura-verify and the server did:key printed at startup.";

function iso(d = new Date()): string {
  return d.toISOString();
}

function localCredential(mandate: Mandate, keys: GuardKeys, now: string): Record<string, unknown> {
  return {
    "@context": ["https://www.w3.org/ns/credentials/v2"],
    id: `urn:ulid:${mandate.mandateId}`,
    type: ["VerifiableCredential", "AgentAuthorityCredential"],
    issuer: "did:web:local.prokura-guard",
    validFrom: mandate.validFrom ?? now,
    validUntil: mandate.expiresAt ?? "9999-12-31T23:59:59.000Z",
    credentialSubject: {
      id: keys.agent.did,
      principal: { id: "did:web:local.prokura-guard", legalName: "local operator" },
      grantedBy: { name: "local operator", method: "local-unsigned" },
      scope: {
        currency: mandate.currency,
        capPerTx: mandate.cap,
        ...(mandate.periodCap ? { capPeriod: { amount: mandate.periodCap, period: "P1D" } } : {}),
        payees: mandate.payees.map((value) =>
          /^[A-Z]{2}\d{2}/.test(value.replace(/\s+/g, "").toUpperCase())
            ? { type: "iban", value: value.replace(/\s+/g, "").toUpperCase() }
            : { type: "domain", value: value.toLowerCase() },
        ),
        rails: [mandate.rail],
        purposes: [mandate.purpose],
        tools: mandate.tools,
      },
    },
  };
}

function emptyExport(mandate: Mandate, keys: GuardKeys): NachweisExport {
  const now = iso();
  return {
    format: "nachweis/v1",
    exportedAt: now,
    subject: mandate.mandateId,
    records: [],
    credential: localCredential(mandate, keys, now),
    server: keys.server.did,
    proof: { type: "Ed25519Canonical", verificationMethod: keys.server.did, signature: "" },
    note: NOTE,
  };
}

function signExport(doc: NachweisExport, keys: GuardKeys): NachweisExport {
  const { proof: _proof, ...body } = doc;
  const signature = signBytes(Buffer.from(canonicalize(body)), loadPrivateKey(keys.server));
  return { ...doc, proof: { type: "Ed25519Canonical", verificationMethod: keys.server.did, signature } };
}

export function loadNachweis(path: string, mandate: Mandate, keys: GuardKeys): NachweisExport {
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as NachweisExport;
    if (parsed?.format === "nachweis/v1" && Array.isArray(parsed.records)) return parsed;
    throw new Error(`${path} is not a nachweis/v1 export`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return emptyExport(mandate, keys);
  }
}

function writeAtomic(path: string, doc: NachweisExport): void {
  mkdirSync(dirname(path) === "" ? "." : dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n");
  renameSync(tmp, path);
}

export interface AppendResult {
  record: NachweisRecord;
  exportDoc: NachweisExport;
}

/** Append a signed, hash-chained ALLOW or DENY record and rewrite the export proof. */
export function appendDecision(
  path: string,
  mandate: Mandate,
  keys: GuardKeys,
  decision: Decision,
  opts: { agentName?: string; now?: Date; spentThisPeriod: string } ,
): AppendResult {
  const now = opts.now ?? new Date();
  const createdAt = iso(now);
  const current = loadNachweis(path, mandate, keys);
  const prev = current.records.at(-1);
  const prevHash = typeof prev?.hash === "string" ? prev.hash : GENESIS;
  const mandatePrevHash = typeof prev?.hash === "string" ? prev.hash : GENESIS;
  const mandateSeq = current.records.length + 1;

  const unsignedIntent = {
    mandateId: mandate.mandateId,
    agentId: keys.agent.did,
    amount: decision.amount,
    currency: decision.currency,
    payee: decision.payee,
    purpose: mandate.purpose,
    reference: { description: `${decision.decision} ${decision.tool}`, item: decision.tool.slice(0, 64) },
    rail: mandate.rail,
    protocol: "mcp",
    nonce: nonce(),
    createdAt,
  };
  const agentKey = loadPrivateKey(keys.agent);
  const intent = {
    ...unsignedIntent,
    agentSignature: signBytes(Buffer.from(canonicalize(unsignedIntent)), agentKey),
  };

  const record: NachweisRecord = {
    id: ulid(now.getTime()),
    prevHash,
    kind: "pay",
    refId: null,
    mandateId: mandate.mandateId,
    agentId: keys.agent.did,
    principalId: "did:web:local.prokura-guard",
    intent,
    intentHash: intentHash(intent),
    decision: decision.decision,
    reasons: decision.reasons,
    stepUp: null,
    gateState: {
      now: createdAt,
      spentThisPeriod: opts.spentThisPeriod,
      seenInvoiceHashes: [],
      seenNonces: [],
      revocationBit: false,
      credentialProofValid: true,
      stepUpApproved: false,
      tool: decision.tool,
    },
    rail: mandate.rail,
    railRef: null,
    railStatus: null,
    amount: decision.amount,
    currency: decision.currency,
    payee: decision.payee,
    createdAt,
    v: 2,
    mandateSeq,
    mandatePrevHash,
    agentName: opts.agentName ?? "prokura-guard",
  };
  record.hash = recordHash(record);
  record.signature = signHash(record.hash as string, loadPrivateKey(keys.server));

  const next: NachweisExport = signExport(
    {
      ...current,
      exportedAt: createdAt,
      subject: record.id as string,
      records: [...current.records, record],
      credential: current.credential ?? localCredential(mandate, keys, createdAt),
      server: keys.server.did,
      note: NOTE,
    },
    keys,
  );
  writeAtomic(path, next);
  return { record, exportDoc: next };
}
