import { readFileSync } from "node:fs";
import { canonicalAmount } from "./money.js";
import { ulid } from "./ulid.js";
import type { Mandate } from "./types.js";

export interface CliConfig {
  mandate: Mandate;
  nachweisPath: string;
  keyFile: string;
  command: string;
  args: string[];
  agentName?: string;
  help: boolean;
  keygen: boolean;
}

const USAGE = `usage:
  prokura-guard [options] -- <mcp-server-cmd> [args...]
  prokura-guard --config guard.json [-- <mcp-server-cmd> ...]
  prokura-guard keygen [--key-file prokura-guard.keys.json]

Zero-signup local MCP spending guardrail. Wraps any stdio MCP server.

options:
  --cap AMOUNT            per-transaction cap (required unless --config)
  --period-cap AMOUNT     optional period cap; ALLOW amounts in the Nachweis count toward it
  --currency CODE         ISO 4217 or ticker, default EUR
  --payees LIST           comma-separated domain or IBAN whitelist
  --tools LIST            comma-separated tool whitelist; omit to allow every tool name
  --expires ISO           mandate expiry (ISO 8601)
  --valid-from ISO        mandate start
  --config FILE           JSON config; CLI flags override it
  --nachweis FILE         Nachweis log, default nachweis.json
  --key-file FILE         local Ed25519 keys, default prokura-guard.keys.json
  --mandate-id ID         mandate id, generated when omitted
  --purpose CODE          purpose written on the intent, default software
  --rail NAME             rail written on the record, default local
  --agent-name NAME       self-declared agent name on v2 records
  --help                  show this message
`;

interface FileConfig {
  cap?: string | number;
  periodCap?: string | number;
  currency?: string;
  payees?: string[] | string;
  tools?: string[] | string;
  expiresAt?: string;
  expires?: string;
  validFrom?: string;
  nachweis?: string;
  keyFile?: string;
  mandateId?: string;
  purpose?: string;
  rail?: string;
  agentName?: string;
  command?: string[];
}

function splitList(value: string[] | string | undefined): string[] {
  if (!value) return [];
  const parts = Array.isArray(value) ? value : value.split(",");
  return parts.map((s) => s.trim()).filter(Boolean);
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} needs a value`);
  return v;
}

function amountFlag(raw: string | number | undefined, fallback?: string): string | undefined {
  if (raw === undefined) return fallback;
  const canon = canonicalAmount(typeof raw === "number" ? raw : raw);
  if (!canon) throw new Error(`invalid amount ${JSON.stringify(raw)}`);
  return canon;
}

export function parseArgv(argv: string[]): CliConfig {
  const help = argv.includes("--help") || argv.includes("-h");
  const keygen = argv[0] === "keygen";
  const dash = argv.indexOf("--");
  const head = dash >= 0 ? argv.slice(0, dash) : argv.filter((a) => a !== "keygen");
  const tail = dash >= 0 ? argv.slice(dash + 1) : [];

  const configPath = flag(head, "--config");
  const file: FileConfig = configPath ? (JSON.parse(readFileSync(configPath, "utf8")) as FileConfig) : {};

  const cap = amountFlag(flag(head, "--cap") ?? file.cap);
  const periodCap = amountFlag(flag(head, "--period-cap") ?? file.periodCap);
  const currency = (flag(head, "--currency") ?? file.currency ?? "EUR").toUpperCase();
  const payees = splitList(flag(head, "--payees") ?? file.payees);
  const tools = splitList(flag(head, "--tools") ?? file.tools);
  const expiresAt = flag(head, "--expires") ?? file.expiresAt ?? file.expires;
  const validFrom = flag(head, "--valid-from") ?? file.validFrom;
  const nachweisPath = flag(head, "--nachweis") ?? file.nachweis ?? "nachweis.json";
  const keyFile = flag(head, "--key-file") ?? file.keyFile ?? "prokura-guard.keys.json";
  const mandateId = flag(head, "--mandate-id") ?? file.mandateId ?? ulid();
  const purpose = flag(head, "--purpose") ?? file.purpose ?? "software";
  const rail = flag(head, "--rail") ?? file.rail ?? "local";
  const agentName = flag(head, "--agent-name") ?? file.agentName;

  const commandParts = tail.length > 0 ? tail : file.command ?? [];
  const command = commandParts[0] ?? "";
  const args = commandParts.slice(1);

  if (!help && !keygen) {
    if (!cap) throw new Error("missing --cap (or cap in --config)");
    if (!command) throw new Error("missing MCP server command after --");
  }

  return {
    help,
    keygen,
    nachweisPath,
    keyFile,
    command,
    args,
    agentName,
    mandate: {
      cap: cap ?? "0.00",
      periodCap,
      currency,
      payees,
      tools,
      expiresAt,
      validFrom,
      mandateId,
      purpose,
      rail,
    },
  };
}

export { USAGE };
