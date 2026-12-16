// MCP Streamable HTTP 서버 단위·통합 테스트
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it } from "vitest";
import { parseHttpArgs, startHttpServer, type StartedHttpServer } from "../src/server/http.js";

let active: StartedHttpServer | undefined;

afterEach(async () => {
  if (active) {
    await active.close();
    active = undefined;
  }
});

describe("parseHttpArgs", () => {
  it("기본값·환경 변수·옵션 파싱", () => {
    expect(parseHttpArgs([], {})).toEqual({ host: "127.0.0.1", port: 3100, path: "/mcp", help: false });
    expect(parseHttpArgs([], { HOST: "0.0.0.0", PORT: "4200" })).toEqual({
      host: "0.0.0.0",
      port: 4200,
      path: "/mcp",
      help: false,
    });
    expect(parseHttpArgs(["--host", "0.0.0.0", "--port", "8080", "--path", "api/mcp"], {})).toEqual({
      host: "0.0.0.0",
      port: 8080,
      path: "/api/mcp",
      help: false,
    });
  });

  it("잘못된 포트·모르는 옵션은 error", () => {
    expect(parseHttpArgs(["--port", "99999"], {})).toHaveProperty("error");
    expect(parseHttpArgs(["--port", "abc"], {})).toHaveProperty("error");
    expect(parseHttpArgs(["--unknown"], {})).toHaveProperty("error");
  });
});

describe("startHttpServer — MCP Streamable HTTP", () => {
  it("헬스체크와 MCP 도구·리소스 조회, 잘못된 세션 오류를 정상 처리한다", async () => {
    active = await startHttpServer({ host: "127.0.0.1", port: 0, path: "/mcp" });

    // 1. 헬스체크
    const healthRes = await fetch(active.healthUrl);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; name: string };
    expect(health).toMatchObject({ status: "ok", name: "krds-a11y" });

    // 2. 세션 없는 비-초기화 요청 → 400, 없는 세션 ID → 404
    const noSess = await fetch(active.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(noSess.status).toBe(400);

    const badSess = await fetch(active.url, {
      method: "POST",
      headers: { "content-type": "application/json", "mcp-session-id": "nonexistent" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(badSess.status).toBe(404);

    // 3. 공식 StreamableHTTPClientTransport로 연결해 도구 9종·리소스·도구 호출 검증
    const transport = new StreamableHTTPClientTransport(new URL(active.url));
    const client = new Client({ name: "http-test", version: "0" });
    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools).toHaveLength(9);

      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri)).toContain("krds://guides/jsp");

      const tokenRes = await client.callTool({ name: "get_tokens", arguments: { query: "primary" } });
      expect((tokenRes.content as { text: string }[])[0]!.text).toContain("--krds-");
    } finally {
      await client.close();
    }
  });
});
