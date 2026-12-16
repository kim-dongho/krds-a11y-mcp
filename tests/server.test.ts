import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { createServer, SERVER_INSTRUCTIONS, SERVER_NAME } from "../src/server/index.js";
import { STACK_GUIDES } from "../src/server/resources.js";

async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  await server.connect(serverSide);
  const client = new Client({ name: "server-test", version: "0" });
  await client.connect(clientSide);
  try {
    return await fn(client);
  } finally {
    await client.close();
    await server.close();
  }
}

describe("createServer", () => {
  it("MCP 서버 인스턴스를 생성한다", () => {
    const server = createServer();
    expect(server).toBeDefined();
    expect(SERVER_NAME).toBe("krds-a11y");
  });
});

describe("SERVER_INSTRUCTIONS — 핵심 규칙 경량화 + 리소스 포인터 (Progressive Disclosure)", () => {
  it("상시 주입 지침은 핵심 루프만 담아 2,000자 이내로 유지한다", () => {
    expect(SERVER_INSTRUCTIONS.length).toBeLessThan(2000);
  });

  it("공통부 기본 동봉(조건부)·시안 유형 확인·공통 수정 후 재검사·리소스 포인터를 담는다", () => {
    expect(SERVER_INSTRUCTIONS).toContain("withSiteChrome: true를 기본으로");
    expect(SERVER_INSTRUCTIONS).toContain("중복 조립 금지");
    expect(SERVER_INSTRUCTIONS).toContain("설명 자료(흐름도·도표·구조도)");
    expect(SERVER_INSTRUCTIONS).toContain("물을 수 없는 환경이면");
    expect(SERVER_INSTRUCTIONS).toContain("이미 검사한 화면을 전부");
    expect(SERVER_INSTRUCTIONS).toContain("krds://guides/jsp");
    expect(SERVER_INSTRUCTIONS).toContain("krds://guides/tailwind");
    expect(SERVER_INSTRUCTIONS).toContain("krds://guides/styling");
    expect(SERVER_INSTRUCTIONS).toContain("krds://components/{id}");
  });
});

describe("MCP Resources — 스택별 세부 가이드와 컴포넌트 명세", () => {
  it("비-npm 스택 킷 서빙·컨텍스트 경로·JSP 인코딩·include h1 중복·에러 페이지 (krds://guides/jsp)", () => {
    const jsp = STACK_GUIDES.jsp.body;
    expect(jsp).toContain("문서루트로 복사");
    expect(jsp).toContain("pageContext.request.contextPath");
    expect(jsp).toContain("pageEncoding");
    expect(jsp).toContain("h1이 두 개가 되기 쉽다");
    expect(jsp).toContain("error-page");
    expect(jsp).toContain("스택트레이스는 화면에 출력하지 말고");
  });

  it("Tailwind prefix(tw)·무계층 로드·클래스 충돌·62.5% 간격 보정 (krds://guides/tailwind)", () => {
    const tw = STACK_GUIDES.tailwind.body;
    expect(tw).toContain('@import "tailwindcss/theme.css" layer(theme) prefix(tw);');
    expect(tw).toContain("layer 래핑 없이");
    expect(tw).toContain("contents");
    expect(tw).toContain("--spacing: 0.4rem");
    expect(tw).toContain("62.5%");
  });

  it("스타일 관례 — <link> 로드·데모 레이아웃 클래스 금지·corrections·:focus-visible (krds://guides/styling)", () => {
    const styling = STACK_GUIDES.styling.body;
    expect(styling).toContain("<link>`로 로드");
    expect(styling).toContain("page-title-wrap");
    expect(styling).toContain('data-krds-a11y="corrections"');
    expect(styling).toContain(":focus-visible");
  });

  it("MCP 프로토콜로 가이드 5종과 컴포넌트 43종 리소스를 조회할 수 있다", async () => {
    await withClient(async (client) => {
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri);
      expect(uris).toContain("krds://guides/jsp");
      expect(uris).toContain("krds://guides/tailwind");
      expect(uris).toContain("krds://guides/styling");
      expect(uris).toContain("krds://guides/react");
      expect(uris).toContain("krds://guides/nextjs");
      expect(uris).toContain("krds://components/button");

      const jspRes = await client.readResource({ uri: "krds://guides/jsp" });
      expect((jspRes.contents[0] as { text: string }).text).toContain("pageEncoding");

      const btnRes = await client.readResource({ uri: "krds://components/button" });
      expect((btnRes.contents[0] as { text: string }).text).toContain("krds:button");
    });
  });
});
