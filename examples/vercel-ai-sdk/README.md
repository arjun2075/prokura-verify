# Vercel AI SDK: `wrapWithProkura(tool, mandate)`

Independent open-source example. It is **not** a Vercel product, not an official AI SDK integration, and not a partnership claim.

`wrapWithProkura` keeps a `tool()`-shaped object and runs the local mandate before `execute`. On DENY the model-facing result is `{ prokuraDenied, reasons, evidenceId }` and the payment function is not called. ALLOW and DENY both write a signed Nachweis.

The demo does **not** call a model. Wire-up with the real SDK:

```ts
import { tool } from "ai";
import { z } from "zod";
import { openLocalGuard } from "../../guard/src/index.ts";
import { wrapWithProkura } from "./wrap.ts";

const guard = openLocalGuard({ mandate, nachweisPath: "nachweis.json", keyFile: "prokura-guard.keys.json" });

const payInvoice = wrapWithProkura(
  tool({
    description: "Pay an invoice",
    inputSchema: z.object({ amount: z.string(), currency: z.string(), payee: z.string() }),
    execute: async (input) => rail.pay(input),
  }),
  { guard, toolName: "pay_invoice" },
);
```

## Run

```bash
cd guard && npm install
cd ../examples/vercel-ai-sdk && npm install && npm run demo
```

Expect one paid invoice, one `CURRENCY_NOT_ALLOWED` refusal, and `VERIFIED`.
