/**
 *  Independent wrapper around a Stripe/PayPal-style refund tool.
 *  Not affiliated with Stripe or PayPal. No API keys, no network.
 *  Cap + payee whitelist + signed refusal, then offline Nachweis verification.
 *
 *    npm install && npm run demo
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openLocalGuard } from "../../guard/src/index.ts";

const dir = mkdtempSync(join(tmpdir(), "prokura-stripe-"));
const nachweisPath = join(dir, "nachweis.json");
const guard = openLocalGuard({
  nachweisPath, keyFile: join(dir, "keys.json"),
  mandate: { cap: "50.00", currency: "EUR", payees: ["stripe.com"], tools: ["create_refund"],
    mandateId: "01STRIPEMANDATE0000000001", purpose: "software", rail: "local" },
});

async function createRefund(args: { amount: string; currency: string; payee: string }) {
  const d = guard.decide({ tool: "create_refund", arguments: args });
  if (d.decision !== "allow") return { refused: true, reasons: d.reasons, evidenceId: d.evidenceId };
  return { refunded: true, evidenceId: d.evidenceId, ...args }; // your Stripe/PayPal call goes here
}

console.log(await createRefund({ amount: "12.00", currency: "EUR", payee: "stripe.com" }));
console.log(await createRefund({ amount: "80.00", currency: "EUR", payee: "evil.example" }));

const tsCli = fileURLToPath(new URL("../../verifier/typescript/src/cli.ts", import.meta.url));
const verify = spawnSync(process.execPath, ["--import", "tsx", tsCli, nachweisPath, "--server-key", guard.serverDid], { encoding: "utf8" });
process.stdout.write(verify.stdout);
if (verify.status !== 0) throw new Error(verify.stderr || "Nachweis did not verify");
