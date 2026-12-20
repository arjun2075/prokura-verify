/**
 * Independent open-source wrapper. Not affiliated with OpenAI, and not an
 * official OpenAI Agents SDK integration.
 *
 * Shape matches a tool input guardrail: run before the payment/refund tool,
 * reject the call when the local mandate denies it, and leave a signed
 * Nachweis record either way.
 */
import { openLocalGuard, type GuardDecision, type Mandate } from "../../guard/src/index.ts";

export interface LocalMandate extends Mandate {}

export function createPaymentGuardrail(opts: {
  mandate: Mandate;
  nachweisPath: string;
  keyFile: string;
}) {
  const guard = openLocalGuard(opts);
  return {
    serverDid: guard.serverDid,
    /** Call this from `inputGuardrails` (or any before-execute hook). */
    async run(toolCall: { name: string; arguments: string | Record<string, unknown> }): Promise<
      { behavior: "allow"; decision: GuardDecision } | { behavior: "rejectContent"; message: string; decision: GuardDecision }
    > {
      const args = typeof toolCall.arguments === "string" ? JSON.parse(toolCall.arguments) : toolCall.arguments;
      const decision = guard.decide({ tool: toolCall.name, arguments: args ?? {} });
      if (decision.decision === "allow") return { behavior: "allow", decision };
      return {
        behavior: "rejectContent",
        message: `prokura-guard refused ${toolCall.name}: ${decision.reasons.join(", ")} (Nachweis ${decision.evidenceId})`,
        decision,
      };
    },
  };
}
