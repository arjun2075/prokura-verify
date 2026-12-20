# OpenAI Agents SDK: tool guardrail before a refund

Independent open-source example. It is **not** an OpenAI product, not an official integration, and not a partnership claim.

A payment or refund tool should not run until a deterministic mandate says allow. This folder shows that check as a tool input guardrail: cap, currency, payee whitelist, tool whitelist, expiry. There is no LLM in the decision. ALLOW and DENY both append a signed Nachweis record that `prokura-verify` checks offline.

The demo does **not** call the OpenAI API. It runs the same before-execute path you would hang off Agents SDK `inputGuardrails`. Wire-up, when you use the real SDK:

```ts
import { defineToolInputGuardrail, tool, ToolGuardrailFunctionOutputFactory } from "@openai/agents";
import { createPaymentGuardrail } from "./guardrail.ts";

const gate = createPaymentGuardrail({ mandate, nachweisPath: "nachweis.json", keyFile: "prokura-guard.keys.json" });

const refundGuard = defineToolInputGuardrail({
  name: "prokura_mandate",
  run: async ({ toolCall }) => {
    const result = await gate.run({ name: toolCall.name, arguments: toolCall.arguments });
    return result.behavior === "allow"
      ? ToolGuardrailFunctionOutputFactory.allow()
      : ToolGuardrailFunctionOutputFactory.rejectContent(result.message);
  },
});

const createRefund = tool({
  name: "create_refund",
  description: "Refund a charge",
  parameters: { /* amount, currency, payee */ },
  inputGuardrails: [refundGuard],
  execute: async (args) => { /* call your rail only after the guardrail allows */ },
});
```

## Run

Needs Node 20+ and the TypeScript verifier dependencies (`cd verifier/typescript && npm install`).

```bash
cd guard && npm install
cd ../examples/openai-agents-sdk && npm install && npm run demo
```

You should see one ALLOW, two DENY results, and `VERIFIED`.
