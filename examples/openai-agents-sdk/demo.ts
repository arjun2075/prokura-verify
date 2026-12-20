/**
 * Runnable offline demo of a payment/refund tool guardrail.
 *
 * Independent wrapper around a fake refund tool. Not an OpenAI product and not
 * an official partnership. This file does not call the OpenAI API; it runs the
 * same before-execute check you would attach as an Agents SDK input guardrail.
 *
 *   npm install && npm run demo
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createPaymentGuardrail } from "./guardrail.ts";

const dir = mkdtempSync(join(tmpdir(), "prokura-openai-"));
const nachweisPath = join(dir, "nachweis.json");
const guardrail = createPaymentGuardrail({
  nachweisPath,
  keyFile: join(dir, "keys.json"),
  mandate: {
    cap: "50.00",
    currency: "EUR",
    payees: ["stripe.com"],
    tools: ["create_refund"],
    mandateId: "01OPENAIMANDATE00000000001",
    purpose: "software",
    rail: "local",
  },
});

let refunds = 0;
async function createRefund(args: { amount: string; currency: string; payee: string }) {
  const gate = await guardrail.run({ name: "create_refund", arguments: args });
  if (gate.behavior !== "allow") {
    console.log("DENY", gate.message);
    return gate;
  }
  refunds += 1;
  console.log("ALLOW refund executed", args, "evidence", gate.decision.evidenceId);
  return { refunded: true, ...args };
}

await createRefund({ amount: "12.00", currency: "EUR", payee: "stripe.com" });
await createRefund({ amount: "80.00", currency: "EUR", payee: "stripe.com" });
await createRefund({ amount: "10.00", currency: "EUR", payee: "evil.example" });

if (refunds !== 1) throw new Error(`expected one refund, got ${refunds}`);

const tsCli = fileURLToPath(new URL("../../verifier/typescript/src/cli.ts", import.meta.url));
const verify = spawnSync(process.execPath, ["--import", "tsx", tsCli, nachweisPath, "--server-key", guardrail.serverDid], {
  encoding: "utf8",
});
process.stdout.write(verify.stdout);
if (verify.status !== 0) {
  process.stderr.write(verify.stderr);
  throw new Error("Nachweis did not verify");
}
console.log("nachweis", nachweisPath);
console.log("records", JSON.parse(readFileSync(nachweisPath, "utf8")).records.length);
