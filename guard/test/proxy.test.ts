import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const guardCli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const mockServer = fileURLToPath(new URL("./mock-mcp-server.mjs", import.meta.url));

function rpc(id: number, method: string, params?: unknown) {
  return JSON.stringify({ jsonrpc: "2.0", id, method, ...(params !== undefined ? { params } : {}) }) + "\n";
}

async function runSession(opts: {
  dir: string;
  lines: string[];
}): Promise<{ stdout: string; stderr: string; code: number | null }> {
  const nachweis = join(opts.dir, "nachweis.json");
  const keys = join(opts.dir, "keys.json");
  const log = join(opts.dir, "invoked.jsonl");
  writeFileSync(log, "");
  const child = spawn(
    process.execPath,
    [
      "--import", "tsx", guardCli,
      "--cap", "50",
      "--currency", "EUR",
      "--payees", "stripe.com,mollie.com",
      "--tools", "create_refund,pay_invoice",
      "--nachweis", nachweis,
      "--key-file", keys,
      "--",
      process.execPath, mockServer,
    ],
    { env: { ...process.env, MOCK_MCP_LOG: log }, stdio: ["pipe", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (c) => { stdout += c; });
  child.stderr.on("data", (c) => { stderr += c; });
  child.stdin.write(opts.lines.join(""));
  child.stdin.end();
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  return { stdout, stderr, code };
}

function parseLines(stdout: string): any[] {
  return stdout.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l));
}

test("ALLOW forwards tools/call; DENY never reaches the wrapped server", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prokura-guard-proxy-"));
  const { stdout, stderr, code } = await runSession({
    dir,
    lines: [
      rpc(1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "t", version: "0" } }),
      JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n",
      rpc(2, "tools/list"),
      rpc(3, "tools/call", { name: "create_refund", arguments: { amount: "12.00", currency: "EUR", payee: "stripe.com" } }),
      rpc(4, "tools/call", { name: "pay_invoice", arguments: { amount: "80.00", currency: "EUR", payee: "stripe.com" } }),
      rpc(5, "tools/call", { name: "list_invoices", arguments: {} }),
    ],
  });
  assert.equal(code, 0, stderr);
  const messages = parseLines(stdout);
  const byId = Object.fromEntries(messages.map((m) => [m.id, m]));
  assert.equal(byId[1].result.serverInfo.name, "mock-mcp");
  assert.equal(byId[2].result.tools.length, 3);
  assert.equal(byId[3].result.structuredContent.invoked, true);
  assert.equal(byId[4].result.isError, true);
  assert.equal(byId[4].result.structuredContent.decision, "deny");
  assert.ok(byId[4].result.structuredContent.reasons.includes("CAP_PER_TX_EXCEEDED"));
  assert.equal(byId[5].result.isError, true);
  assert.deepEqual(byId[5].result.structuredContent.reasons, ["TOOL_NOT_ALLOWED"]);

  const invoked = readFileSync(join(dir, "invoked.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(invoked.map((x) => x.name), ["create_refund"]);

  const doc = JSON.parse(readFileSync(join(dir, "nachweis.json"), "utf8"));
  const keys = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8"));
  assert.equal(doc.records.length, 3);
  assert.equal(doc.records[0].decision, "allow");
  assert.equal(doc.records[1].decision, "deny");
  assert.equal(doc.records[2].decision, "deny");
  const tsCli = fileURLToPath(new URL("../../verifier/typescript/src/cli.ts", import.meta.url));
  const ts = spawnSync(process.execPath, ["--import", "tsx", tsCli, join(dir, "nachweis.json"), "--server-key", keys.server.did], { encoding: "utf8" });
  assert.equal(ts.status, 0, ts.stdout + ts.stderr);
  assert.match(ts.stdout, /VERIFIED/);
});

test("config file supplies the mandate", async () => {
  const dir = mkdtempSync(join(tmpdir(), "prokura-guard-cfg-"));
  const config = join(dir, "guard.json");
  writeFileSync(config, JSON.stringify({
    cap: "25.00",
    currency: "EUR",
    payees: ["stripe.com"],
    tools: ["create_refund"],
    nachweis: join(dir, "nachweis.json"),
    keyFile: join(dir, "keys.json"),
    command: [process.execPath, mockServer],
  }));
  const child = spawn(
    process.execPath,
    ["--import", "tsx", guardCli, "--config", config],
    { stdio: ["pipe", "pipe", "pipe"] },
  );
  let stdout = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (c) => { stdout += c; });
  child.stdin.write(rpc(1, "tools/call", { name: "create_refund", arguments: { amount: "10.00", currency: "EUR", payee: "stripe.com" } }));
  child.stdin.end();
  const code = await new Promise<number | null>((resolve) => child.on("exit", resolve));
  assert.equal(code, 0);
  const msg = parseLines(stdout)[0];
  assert.equal(msg.result.structuredContent.invoked, true);
});
