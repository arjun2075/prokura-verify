/**
 * Runnable offline demo of wrapWithProkura(tool, mandate).
 *
 * Independent wrapper. Not a Vercel product and not an official partnership.
 * This file does not call a model provider. It runs the same execute wrapper
 * you would put around Vercel AI SDK tool() calls.
 *
 *   npm install && npm run demo
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLocalGuard } from "../../guard/src/index.ts";
import { wrapWithProkura } from "./wrap.ts";

const dir = mkdtempSync(join(tmpdir(), "prokura-vercel-"));
const nachweisPath = join(dir, "nachweis.json");
const guard = openLocalGuard({
  nachweisPath,
  keyFile: join(dir, "keys.json"),
  mandate: {
    cap: "50.00",
    currency: "EUR",
    payees: ["stripe.com"],
    tools: ["pay_invoice"],
    mandateId: "01VERCELMANDATE0000000001",
    purpose: "software",
    rail: "local",
  },
});

const payInvoice = {
  description: "Pay an invoice",
  execute: async (input: { amount: string; currency: string; payee: string }) => ({ paid: true, ...input }),
};

const guarded = wrapWithProkura(payInvoice, { guard, toolName: "pay_invoice" });

console.log(await guarded.execute!({ amount: "20.00", currency: "EUR", payee: "stripe.com" }));
console.log(await guarded.execute!({ amount: "20.00", currency: "USD", payee: "stripe.com" }));

const tsCli = fileURLToPath(new URL("../../verifier/typescript/src/cli.ts", import.meta.url));
const verify = spawnSync(process.execPath, ["--import", "tsx", tsCli, nachweisPath, "--server-key", guard.serverDid], {
  encoding: "utf8",
});
process.stdout.write(verify.stdout);
if (verify.status !== 0) throw new Error(verify.stderr || "Nachweis did not verify");
