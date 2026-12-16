// validate_page 확장 기능 통합 테스트 — ARIA 스냅샷 수집 + includeScreenshot MCP 이미지 반환
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, describe, expect, it } from "vitest";
import { closeSharedBrowser } from "../src/report/browser-pool.js";
import { createServer } from "../src/server/index.js";

const outDir = mkdtempSync(join(tmpdir(), "krds-a11y-val-enh-"));

afterAll(async () => {
  await closeSharedBrowser();
  rmSync(outDir, { recursive: true, force: true });
});

async function callValidate(args: Record<string, unknown>) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  await server.connect(serverSide);
  const client = new Client({ name: "val-enh-test", version: "0" });
  await client.connect(clientSide);
  try {
    return await client.callTool({ name: "validate_page", arguments: args });
  } finally {
    await client.close();
    await server.close();
  }
}

describe("validate_page ARIA 스냅샷 & includeScreenshot", () => {
  it("기본 호출은 텍스트만 반환하고 리포트·JSON에 ARIA 스냅샷을 포함한다", async () => {
    const res = await callValidate({
      filePath: "templates/login-id.preview.html",
      outDir,
      screen: "login-text-only",
    });
    const content = res.content as { type: string; text?: string }[];
    expect(content).toHaveLength(1);
    expect(content[0]!.type).toBe("text");
    expect(content[0]!.text).toContain("## 접근성 트리 (ARIA 스냅샷)");
    expect(content[0]!.text).toContain("```yaml");

    const rawPathMatch = content[0]!.text!.match(/원시 데이터: (.+\.json)/);
    expect(rawPathMatch).toBeTruthy();
    const raw = JSON.parse(readFileSync(rawPathMatch![1]!.trim(), "utf8"));
    expect(typeof raw.results[0].ariaSnapshot).toBe("string");
    expect(raw.results[0].ariaSnapshot.length).toBeGreaterThan(20);
  }, 60_000);

  it("includeScreenshot: viewport는 텍스트와 PNG 이미지 블록을 함께 반환한다", async () => {
    const res = await callValidate({
      filePath: "templates/login-id.preview.html",
      outDir,
      screen: "login-with-shot",
      includeScreenshot: "viewport",
    });
    const content = res.content as { type: string; text?: string; data?: string; mimeType?: string }[];
    expect(content).toHaveLength(2);
    expect(content[0]!.type).toBe("text");
    expect(content[1]!.type).toBe("image");
    expect(content[1]!.mimeType).toBe("image/png");
    const buf = Buffer.from(content[1]!.data!, "base64");
    // PNG 매직 바이트 (89 50 4E 47)
    expect(buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe(true);
  }, 60_000);
});
