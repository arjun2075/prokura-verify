export { parseArgv, USAGE } from "./args.js";
export { evaluateMandate, spentFromRecords } from "./gate.js";
export { extractPayment, payeeAllowed } from "./extract.js";
export { LocalGuard, openLocalGuard } from "./guard.js";
export type { GuardDecision } from "./guard.js";
export { generateKeys, loadOrCreateKeys, ed25519DidKey } from "./keys.js";
export { appendDecision, loadNachweis } from "./nachweis.js";
export { runProxy } from "./proxy.js";
export { canonicalAmount, cents, addAmounts } from "./money.js";
export { canonicalize, recordHash, intentHash, GENESIS } from "./hash.js";
export type {
  Decision,
  GuardKeys,
  GuardOptions,
  Mandate,
  NachweisExport,
  Payee,
  ToolCall,
} from "./types.js";
