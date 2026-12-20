import { evaluateMandate, spentFromRecords } from "./gate.js";
import { loadOrCreateKeys } from "./keys.js";
import { canonicalAmount } from "./money.js";
import { appendDecision, loadNachweis } from "./nachweis.js";
import type { Decision, GuardKeys, GuardOptions, NachweisRecord, ToolCall } from "./types.js";

export interface GuardDecision extends Decision {
  record: NachweisRecord;
  evidenceId: string;
}

export class LocalGuard {
  readonly keys: GuardKeys;
  readonly serverDid: string;
  private spent: string;

  constructor(private readonly opts: GuardOptions) {
    if (!canonicalAmount(opts.mandate.cap)) throw new Error(`invalid cap ${opts.mandate.cap}`);
    this.keys = loadOrCreateKeys(opts.keyFile);
    this.serverDid = this.keys.server.did;
    const existing = loadNachweis(opts.nachweisPath, opts.mandate, this.keys);
    this.spent = spentFromRecords(existing.records);
  }

  /** Evaluate a tool call, append a signed Nachweis record, and return the decision. */
  decide(call: ToolCall, now = new Date()): GuardDecision {
    const decision = evaluateMandate(this.opts.mandate, call, { now, spentThisPeriod: this.spent });
    const { record } = appendDecision(this.opts.nachweisPath, this.opts.mandate, this.keys, decision, {
      agentName: this.opts.agentName,
      now,
      spentThisPeriod: this.spent,
    });
    if (decision.decision === "allow") this.spent = spentFromRecords([
      ...loadNachweis(this.opts.nachweisPath, this.opts.mandate, this.keys).records,
    ]);
    return { ...decision, record, evidenceId: String(record.id) };
  }
}

export function openLocalGuard(opts: GuardOptions): LocalGuard {
  return new LocalGuard(opts);
}
