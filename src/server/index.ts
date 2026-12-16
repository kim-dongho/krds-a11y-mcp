import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../../package.json";
import { kitVersionWarning } from "../mapping/kit-markup.js";
import { closeSharedBrowser } from "../report/browser-pool.js";
import { registerResources } from "./resources.js";
import { registerTools } from "./tools/index.js";

export const SERVER_NAME = "krds-a11y";
// 패키지 버전과 자동 동기화 — 번들 시점에 인라인된다 (하드코딩 드리프트 방지)
export const SERVER_VERSION = pkg.version;

/**
 * MCP 서버 인스턴스를 만든다.
 * 도구는 매핑표 v1(리포트 PoC 검증 완료) 데이터를 근거로 동작한다.
 */
// MCP initialize 응답에 실리는 핵심 사용 지침 — 매 세션 컨텍스트에 상시 주입되므로 핵심 루프만 유지한다.
// 스택별 세부 규칙(JSP·Tailwind·스타일·React·Next.js)은 MCP Resources(krds://guides/*)로 필요할 때 로드한다.
export const SERVER_INSTRUCTIONS = [
  "KRDS 기반 공공 웹 페이지·컴포넌트를 만들 때는 직접 마크업을 짓지 말고 이 서버의 도구를 먼저 쓴다:",
  "- 페이지는 get_page_scaffold, 부품은 get_component. UI 부품(입력·버튼·셀렉트·탭)을 직접 발명하지 않는다.",
  "- 완성 페이지에 공통 레이아웃(헤더·푸터)이 아직 없으면 withSiteChrome: true를 기본으로 켠다(이미 공통 레이아웃이 있으면 중복 조립 금지). 일부러 뺀 페이지는 body에 data-krds-a11y=\"no-chrome\"을 붙인다.",
  "- 이미지를 받으면 화면 시안인지 설명 자료(흐름도·도표·구조도)인지 먼저 판단한다. 설명 자료로 보이면 재현할지 실제 화면을 구현할지 확인하고, 물을 수 없는 환경이면 실제 화면 구현으로 진행하며 가정을 명시한다.",
  "- 필수 입력(레이블·alt·페이지 제목 등)은 임의로 채우지 말고 사용자에게 실제 값을 묻는다. 템플릿의 접근성 교정분(aria·랜드마크·제목 위계·건너뛰기 링크)은 되돌리지 않으며 래퍼 요소를 끼우지 않는다.",
  "- 색·간격·글자 크기는 get_tokens, 아이콘 경로(img/img) 404는 get_icon_fix_css를 쓴다. 킷 원본(node_modules/krds-uiux 및 복사본)은 수정 금지(PreToolUse 훅 차단).",
  "- 접근성 검사는 validate_page, 시각·폰트·여백 확인은 inspect_page로 한다 — 프로젝트 안에 임시 검사 스크립트를 만들지 않는다. dev 서버 url 검사 시 sourceDir을 넘겨 낡음 판정을 활성화한다.",
  "- 공통 CSS·레이아웃·공통 컴포넌트를 고치면 이미 검사한 화면을 전부 validate_page로 재검사한다(reports/SUMMARY.md 참고).",
  "- 완료 기준: ① validate_page 위반 0(남으면 Stop 훅 차단) ② 전체 스크린샷 시각 확인(includeScreenshot: \"full\" 또는 저장된 파일) + ARIA 스냅샷 점검 ③ http URL 및 수동 확인 체크리스트 전달.",
  "- 스택별 세부 규칙은 필요할 때 MCP 리소스로 읽어라: JSP·서블릿(krds://guides/jsp), Tailwind 공존(krds://guides/tailwind), 스타일·CSS 관례(krds://guides/styling), React·Next.js(krds://guides/react, krds://guides/nextjs 또는 get_framework_guide), 컴포넌트 명세(krds://components/{id}).",
].join("\n");

export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    { instructions: SERVER_INSTRUCTIONS },
  );
  registerTools(server);
  registerResources(server);
  return server;
}

export async function startServer(): Promise<void> {
  const server = createServer();
  // 클라이언트 연결이 끊기면 재사용 중이던 공유 Chromium을 정리한다
  server.server.onclose = () => {
    void closeSharedBrowser();
  };
  // stdout은 MCP 통신 전용 — 경고는 stderr로 (클라이언트 로그에 남는다)
  const kitWarning = kitVersionWarning();
  if (kitWarning) console.error(`[krds-a11y] ${kitWarning}`);
  await server.connect(new StdioServerTransport());
}
