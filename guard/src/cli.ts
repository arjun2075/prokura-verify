#!/usr/bin/env node
import { parseArgv, USAGE } from "./args.js";
import { openLocalGuard } from "./guard.js";
import { generateKeys } from "./keys.js";
import { runProxy } from "./proxy.js";
import { writeFileSync } from "node:fs";

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgv(process.argv.slice(2));
  } catch (e) {
    console.error(`prokura-guard: ${(e as Error).message}`);
    console.error(USAGE);
    return 2;
  }

  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }

  if (parsed.keygen) {
    const keys = generateKeys();
    writeFileSync(parsed.keyFile, JSON.stringify(keys, null, 2) + "\n", { mode: 0o600 });
    console.error(`wrote ${parsed.keyFile}`);
    console.error(`server ${keys.server.did}`);
    console.error(`agent  ${keys.agent.did}`);
    return 0;
  }

  const guard = openLocalGuard({
    mandate: parsed.mandate,
    nachweisPath: parsed.nachweisPath,
    keyFile: parsed.keyFile,
    agentName: parsed.agentName,
  });

  console.error(`prokura-guard: local mandate ${parsed.mandate.mandateId}`);
  console.error(`prokura-guard: cap ${parsed.mandate.cap} ${parsed.mandate.currency}; payees ${parsed.mandate.payees.join(",") || "(none)"}`);
  console.error(`prokura-guard: tools ${parsed.mandate.tools.join(",") || "(any)"}`);
  console.error(`prokura-guard: nachweis ${parsed.nachweisPath}`);
  console.error(`prokura-guard: verify with: prokura-verify ${parsed.nachweisPath} --server-key ${guard.serverDid}`);

  return runProxy({ command: parsed.command, args: parsed.args, guard });
}

main().then((code) => process.exit(code), (err) => {
  console.error(`prokura-guard: ${(err as Error).message}`);
  process.exit(1);
});
