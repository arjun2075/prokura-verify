import { spawn, type ChildProcess } from "node:child_process";
import { LocalGuard } from "./guard.js";
import { denyResult, encodeMessage, isToolsCall, MessageBuffer, type FrameMode } from "./jsonrpc.js";

export interface ProxyOptions {
  command: string;
  args: string[];
  guard: LocalGuard;
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
}

function argsOf(params: { arguments?: unknown } | undefined): Record<string, unknown> {
  const a = params?.arguments;
  return a && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, unknown>) : {};
}

/**
 * Sit between an MCP client (stdio) and a child MCP server. tools/call is
 * evaluated before it is forwarded. DENY never reaches the child.
 */
export function runProxy(opts: ProxyOptions): Promise<number> {
  const stdin = opts.stdin ?? process.stdin;
  const stdout = opts.stdout ?? process.stdout;
  const stderr = opts.stderr ?? process.stderr;

  const child: ChildProcess = spawn(opts.command, opts.args, {
    stdio: ["pipe", "pipe", "pipe"],
  });

  let clientMode: FrameMode = "ndjson";
  let childMode: FrameMode = "ndjson";
  const fromClient = new MessageBuffer();
  const fromChild = new MessageBuffer();
  let chain = Promise.resolve();

  const writeClient = (value: unknown) => {
    stdout.write(encodeMessage(value, clientMode));
  };
  const writeChild = (value: unknown) => {
    child.stdin?.write(encodeMessage(value, childMode));
  };

  const onClientMessage = (value: unknown, mode: FrameMode) => {
    clientMode = mode;
    childMode = mode;
    if (isToolsCall(value)) {
      const tool = typeof value.params?.name === "string" ? value.params.name : "";
      const decision = opts.guard.decide({ tool, arguments: argsOf(value.params) });
      if (decision.decision !== "allow") {
        if (value.id !== undefined) writeClient(denyResult(value.id, decision));
        return;
      }
    }
    writeChild(value);
  };

  stdin.on("data", (chunk: Buffer | string) => {
    chain = chain.then(() => {
      const messages = fromClient.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      for (const msg of messages) onClientMessage(msg.value, msg.mode);
    }).catch((err: Error) => {
      stderr.write(`prokura-guard: ${err.message}\n`);
    });
  });

  child.stdout?.on("data", (chunk: Buffer) => {
    try {
      const messages = fromChild.push(chunk);
      for (const msg of messages) {
        childMode = msg.mode;
        writeClient(msg.value);
      }
    } catch (err) {
      stderr.write(`prokura-guard: child stdout: ${(err as Error).message}\n`);
    }
  });

  child.stderr?.on("data", (chunk: Buffer) => stderr.write(chunk));

  stdin.on("end", () => child.stdin?.end());

  return new Promise((resolve) => {
    child.on("error", (err) => {
      stderr.write(`prokura-guard: failed to start ${opts.command}: ${err.message}\n`);
      resolve(1);
    });
    child.on("exit", (code, signal) => {
      if (signal) resolve(1);
      else resolve(code ?? 0);
    });
  });
}
