/** Local mandate enforced by prokura-guard. Amounts are decimal strings with two fraction digits. */
export interface Mandate {
  /** Per-transaction cap, e.g. "50.00". */
  cap: string;
  /** Optional period cap. When set, ALLOW amounts in the Nachweis count toward it. */
  periodCap?: string;
  /** ISO 4217 or stablecoin ticker, e.g. "EUR". */
  currency: string;
  /** Domain or IBAN whitelist. Empty means every payee is refused when a payee is required. */
  payees: string[];
  /** Tool whitelist. Empty means every tool is refused. */
  tools: string[];
  /** ISO 8601 expiry. Absent means the mandate does not expire. */
  expiresAt?: string;
  /** Optional start. Absent means the mandate is already valid. */
  validFrom?: string;
  mandateId: string;
  purpose: string;
  rail: string;
}

export interface Payee {
  type: "domain" | "iban";
  value: string;
  name?: string;
}

export interface ToolCall {
  tool: string;
  arguments: Record<string, unknown>;
}

export interface GateInput {
  now: Date;
  spentThisPeriod: string;
}

export interface Decision {
  decision: "allow" | "deny";
  reasons: string[];
  amount: string;
  currency: string;
  payee: Payee;
  tool: string;
}

export interface KeyPair {
  did: string;
  /** PKCS#8 DER, base64. */
  privateKeyPkcs8: string;
}

export interface GuardKeys {
  server: KeyPair;
  agent: KeyPair;
}

export interface NachweisRecord {
  [k: string]: unknown;
}

export interface NachweisExport {
  format: "nachweis/v1";
  exportedAt: string;
  subject: string;
  records: NachweisRecord[];
  credential: Record<string, unknown>;
  server: string;
  proof: { type: "Ed25519Canonical"; verificationMethod: string; signature: string };
  note?: string;
}

export interface GuardOptions {
  mandate: Mandate;
  nachweisPath: string;
  keyFile: string;
  agentName?: string;
}
