/** Newline-delimited JSON-RPC, plus Content-Length framing used by older MCP stdio. */

export type FrameMode = "ndjson" | "headers";

export interface ParsedMessage {
  value: unknown;
  mode: FrameMode;
}

export class MessageBuffer {
  private buf = Buffer.alloc(0);
  private mode: FrameMode | undefined;

  push(chunk: Buffer): ParsedMessage[] {
    this.buf = Buffer.concat([this.buf, chunk]);
    const out: ParsedMessage[] = [];
    while (true) {
      const msg = this.tryRead();
      if (!msg) break;
      out.push(msg);
    }
    return out;
  }

  private tryRead(): ParsedMessage | undefined {
    if (this.buf.length === 0) return undefined;
    const start = this.buf.toString("utf8", 0, Math.min(this.buf.length, 32)).trimStart();
    if (!this.mode) this.mode = /^content-length:/i.test(start) ? "headers" : "ndjson";
    return this.mode === "headers" ? this.readHeaders() : this.readNdjson();
  }

  private readNdjson(): ParsedMessage | undefined {
    const nl = this.buf.indexOf(0x0a);
    if (nl < 0) return undefined;
    const line = this.buf.subarray(0, nl).toString("utf8").replace(/\r$/, "").trim();
    this.buf = this.buf.subarray(nl + 1);
    if (!line) return this.tryRead();
    return { value: JSON.parse(line), mode: "ndjson" };
  }

  private readHeaders(): ParsedMessage | undefined {
    const sep = this.buf.indexOf("\r\n\r\n");
    if (sep < 0) return undefined;
    const header = this.buf.subarray(0, sep).toString("utf8");
    const match = /content-length:\s*(\d+)/i.exec(header);
    if (!match) throw new Error("MCP frame missing Content-Length");
    const len = Number(match[1]);
    const bodyStart = sep + 4;
    if (this.buf.length < bodyStart + len) return undefined;
    const body = this.buf.subarray(bodyStart, bodyStart + len).toString("utf8");
    this.buf = this.buf.subarray(bodyStart + len);
    return { value: JSON.parse(body), mode: "headers" };
  }
}

export function encodeMessage(value: unknown, mode: FrameMode): Buffer {
  const json = JSON.stringify(value);
  if (mode === "headers") {
    const body = Buffer.from(json, "utf8");
    return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "utf8"), body]);
  }
  return Buffer.from(json + "\n", "utf8");
}

export function isToolsCall(value: unknown): value is {
  jsonrpc?: string;
  id?: unknown;
  method: "tools/call";
  params?: { name?: unknown; arguments?: unknown };
} {
  return !!value && typeof value === "object" && !Array.isArray(value) && (value as { method?: unknown }).method === "tools/call";
}

export function denyResult(id: unknown, decision: { reasons: string[]; evidenceId: string; tool: string }): unknown {
  const body = {
    decision: "deny",
    reasons: decision.reasons,
    evidenceId: decision.evidenceId,
    tool: decision.tool,
    message: `prokura-guard refused ${decision.tool}: ${decision.reasons.join(", ")}`,
  };
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    result: {
      isError: true,
      content: [{ type: "text", text: JSON.stringify(body) }],
      structuredContent: body,
    },
  };
}
