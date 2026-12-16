// MCP Streamable HTTP 서버 — 팀 공유 서버·Docker(Chromium 내장) 환경에서 로컬 Playwright 설치 없이 사용.
// Node 기본 http 모듈 + SDK StreamableHTTPServerTransport 조합으로 외부 프레임워크 의존을 추가하지 않는다.
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { kitVersionWarning } from "../mapping/kit-markup.js";
import { closeSharedBrowser } from "../report/browser-pool.js";
import { createServer, SERVER_NAME, SERVER_VERSION } from "./index.js";

const MAX_BODY_BYTES = 4 * 1024 * 1024;

export type HttpServerArgs = {
  host: string;
  port: number;
  path: string;
  help: boolean;
};

export const SERVE_USAGE = [
  "사용법: krds-a11y-mcp serve [옵션]",
  "       krds-a11y-mcp --http [옵션]",
  "",
  "MCP Streamable HTTP 전송 모드로 서버를 기동한다 (원격·Docker 공유 서버용).",
  "",
  "옵션:",
  "  --host <주소>   바인드 주소 (기본 127.0.0.1, 환경 변수 HOST)",
  "  --port <포트>   리스닝 포트 (기본 3100, 환경 변수 PORT)",
  "  --path <경로>   MCP 엔드포인트 경로 (기본 /mcp)",
  "  --help          이 도움말",
  "",
  "엔드포인트:",
  "  POST/GET/DELETE <경로>   MCP Streamable HTTP",
  "  GET /health              헬스체크 (JSON)",
].join("\n");

export function parseHttpArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): HttpServerArgs | { error: string } {
  const envPort = env.PORT ? Number(env.PORT) : 3100;
  const args: HttpServerArgs = {
    host: env.HOST?.trim() || "127.0.0.1",
    port: Number.isInteger(envPort) && envPort >= 0 && envPort <= 65535 ? envPort : 3100,
    path: "/mcp",
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") {
      args.help = true;
    } else if (a === "--host" || a === "--port" || a === "--path") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) return { error: `${a} 에는 값이 필요하다` };
      if (a === "--host") args.host = v;
      else if (a === "--path") args.path = v.startsWith("/") ? v : `/${v}`;
      else {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 65535) return { error: `--port 는 0~65535 정수여야 한다: ${v}` };
        args.port = n;
      }
    } else {
      return { error: `모르는 옵션: ${a}` };
    }
  }
  return args;
}

function isInitBody(body: unknown): boolean {
  if (Array.isArray(body)) return body.some((m) => typeof m === "object" && m !== null && (m as { method?: unknown }).method === "initialize");
  return typeof body === "object" && body !== null && (body as { method?: unknown }).method === "initialize";
}

function readJsonBody(req: IncomingMessage): Promise<{ ok: true; body: unknown } | { ok: false; status: number; message: string }> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        resolve({ ok: false, status: 413, message: "Request body too large" });
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({ ok: false, status: 400, message: "Empty request body" });
        return;
      }
      try {
        resolve({ ok: true, body: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, status: 400, message: "Invalid JSON body" });
      }
    });
    req.on("error", () => resolve({ ok: false, status: 400, message: "Request read error" }));
  });
}

function jsonRpcError(res: ServerResponse, status: number, code: number, message: string): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }));
}

export type StartedHttpServer = {
  server: Server;
  host: string;
  port: number;
  url: string;
  healthUrl: string;
  close: () => Promise<void>;
};

export async function startHttpServer(opts: { host: string; port: number; path: string }): Promise<StartedHttpServer> {
  type SessionEntry = { server: McpServer; transport: StreamableHTTPServerTransport };
  const sessions = new Map<string, SessionEntry>();

  const httpServer = createHttpServer(async (req, res) => {
    const urlPath = new URL(req.url ?? "/", "http://localhost").pathname;

    if (urlPath === "/health" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ status: "ok", name: SERVER_NAME, version: SERVER_VERSION, sessions: sessions.size }));
      return;
    }

    if (urlPath !== opts.path) {
      res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Not Found" }));
      return;
    }

    const sessionIdHeader = req.headers["mcp-session-id"];
    const sessionId = typeof sessionIdHeader === "string" ? sessionIdHeader : undefined;

    try {
      if (req.method === "POST") {
        const parsed = await readJsonBody(req);
        if (!parsed.ok) {
          jsonRpcError(res, parsed.status, -32700, parsed.message);
          return;
        }
        if (sessionId) {
          const existing = sessions.get(sessionId);
          if (!existing) {
            jsonRpcError(res, 404, -32001, "Session not found");
            return;
          }
          await existing.transport.handleRequest(req, res, parsed.body);
          return;
        }
        if (!isInitBody(parsed.body)) {
          jsonRpcError(res, 400, -32000, "Bad Request: No valid session ID provided");
          return;
        }
        const mcpServer = createServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            sessions.set(sid, { server: mcpServer, transport });
          },
        });
        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid) sessions.delete(sid);
        };
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res, parsed.body);
        return;
      }

      if (req.method === "GET" || req.method === "DELETE") {
        if (!sessionId) {
          jsonRpcError(res, 400, -32000, "Bad Request: Missing mcp-session-id header");
          return;
        }
        const existing = sessions.get(sessionId);
        if (!existing) {
          jsonRpcError(res, 404, -32001, "Session not found");
          return;
        }
        await existing.transport.handleRequest(req, res);
        return;
      }

      res.writeHead(405, { allow: "GET, POST, DELETE" });
      res.end();
    } catch (error) {
      if (!res.headersSent) {
        jsonRpcError(res, 500, -32603, error instanceof Error ? error.message : "Internal server error");
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(opts.port, opts.host, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  const addr = httpServer.address() as AddressInfo;
  const displayHost = opts.host === "0.0.0.0" ? "127.0.0.1" : opts.host;
  const close = async () => {
    for (const entry of [...sessions.values()]) {
      try {
        await entry.transport.close();
        await entry.server.close();
      } catch {
        /* 종료 중 오류 무시 */
      }
    }
    sessions.clear();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await closeSharedBrowser();
  };

  return {
    server: httpServer,
    host: opts.host,
    port: addr.port,
    url: `http://${displayHost}:${addr.port}${opts.path}`,
    healthUrl: `http://${displayHost}:${addr.port}/health`,
    close,
  };
}

export async function runServeCli(argv: string[]): Promise<number> {
  const parsed = parseHttpArgs(argv);
  if ("error" in parsed) {
    console.error(`${parsed.error}\n\n${SERVE_USAGE}`);
    return 64;
  }
  if (parsed.help) {
    console.log(SERVE_USAGE);
    return 0;
  }
  const kitWarning = kitVersionWarning();
  if (kitWarning) console.error(`[krds-a11y] ${kitWarning}`);

  const started = await startHttpServer(parsed);
  console.error(`[krds-a11y] MCP Streamable HTTP listening at ${started.url} (health: ${started.healthUrl})`);

  await new Promise<void>((resolve) => {
    const shutdown = () => {
      void started.close().finally(resolve);
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  });
  return 0;
}
