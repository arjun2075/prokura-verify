/**
 * Independent open-source helper. Not affiliated with Vercel, and not an
 * official Vercel AI SDK integration.
 *
 * wrapWithProkura(tool, mandate) keeps the AI SDK tool() shape and runs the
 * local mandate before execute. DENY returns a structured refusal; execute
 * is not called.
 */
import type { LocalGuard } from "../../guard/src/index.ts";

export interface AiTool<I, O> {
  description?: string;
  inputSchema?: unknown;
  execute?: (input: I, options?: unknown) => Promise<O> | O;
}

export interface MandateHandle {
  guard: LocalGuard;
  toolName: string;
}

export function wrapWithProkura<I extends Record<string, unknown>, O>(
  toolDef: AiTool<I, O>,
  mandate: MandateHandle,
): AiTool<I, O | { prokuraDenied: true; reasons: string[]; evidenceId: string }> {
  const execute = toolDef.execute;
  if (!execute) throw new Error("wrapWithProkura needs a tool with execute");
  return {
    ...toolDef,
    execute: async (input, options) => {
      const decision = mandate.guard.decide({ tool: mandate.toolName, arguments: input });
      if (decision.decision !== "allow") {
        return { prokuraDenied: true, reasons: decision.reasons, evidenceId: decision.evidenceId };
      }
      return execute(input, options);
    },
  };
}
