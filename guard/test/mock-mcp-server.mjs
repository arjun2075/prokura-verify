#!/usr/bin/env node
/**
 * Tiny stdio MCP server used by prokura-guard tests.
 * Records every tools/call name to MOCK_MCP_LOG (one JSON object per line).
 */
import { appendFileSync } from "node:fs";

const logPath = process.env.MOCK_MCP_LOG;
const seen = [];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function handle(msg) {
  if (!msg || typeof msg !== "object") return;
  if (msg.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "mock-mcp", version: "0.0.0" },
      },
    });
    return;
  }
  if (msg.method === "notifications/initialized") return;
  if (msg.method === "tools/list") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        tools: [
          { name: "create_refund", description: "Refund", inputSchema: { type: "object" } },
          { name: "pay_invoice", description: "Pay", inputSchema: { type: "object" } },
          { name: "list_invoices", description: "List", inputSchema: { type: "object" } },
        ],
      },
    });
    return;
  }
  if (msg.method === "tools/call") {
    const name = msg.params?.name;
    seen.push(name);
    if (logPath) appendFileSync(logPath, JSON.stringify({ name, arguments: msg.params?.arguments ?? {} }) + "\n");
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        content: [{ type: "text", text: JSON.stringify({ ok: true, tool: name, invoked: true }) }],
        structuredContent: { ok: true, tool: name, invoked: true },
      },
    });
    return;
  }
  if (msg.id !== undefined) {
    send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: `unknown method ${msg.method}` } });
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  while (true) {
    const nl = buf.indexOf("\n");
    if (nl < 0) break;
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    handle(JSON.parse(line));
  }
});
