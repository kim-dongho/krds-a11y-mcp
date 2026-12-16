// MCP Resources — 스택별 세부 가이드와 컴포넌트 명세를 필요할 때만 로드한다 (Progressive Disclosure).
// SERVER_INSTRUCTIONS에 모든 스택(JSP·Tailwind·React·Next.js) 규칙을 상시 주입하면 컨텍스트를
// 낭비하고 핵심 지침의 준수율이 떨어진다. 핵심 루프만 instructions에 남기고 나머지는 리소스로 분리한다.
import { ResourceTemplate, type McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { COMPONENT_MAPPINGS } from "../mapping/components.generated.js";
import { frameworkGuide } from "./framework-guide.js";
import { byId, itemLabel } from "./tools/shared.js";

export const STACK_GUIDES = {
  jsp: {
    uri: "krds://guides/jsp",
    title: "JSP·서블릿·비-npm 스택 KRDS 가이드",
    description: "문서루트 킷 서빙, 컨텍스트 경로, .jspf 인코딩, 레거시 헤더 h1 중복, Tomcat 에러 페이지",
    body: [
      "# JSP·서블릿·비-npm 스택 × KRDS 가이드",
      "",
      "## 1. 킷 서빙 및 컨텍스트 경로",
      "",
      "- npm을 서빙하지 않는 스택(JSP·서블릿·정적 서버)에서는 킷을 문서루트로 복사해 서빙한다 (예: `node_modules/krds-uiux` → `webapp/krds-uiux` 전체 복사).",
      "- `get_icon_fix_css`에는 `assetBase`로 서빙 경로(`/krds-uiux`)를 넘겨라. 복사본 수정 금지 — 교정은 별도 CSS로 하고, 킷을 업데이트하면 복사본도 다시 복사한다.",
      "- 컨텍스트 경로(`/myapp` 등)로 배포되는 서블릿 앱에서는 루트절대 경로(`/krds-uiux/…`)가 404가 되거나 다른 컨텍스트의 자산을 로드한다 — JSP에서는 `${pageContext.request.contextPath}`를 경로 앞에 붙이고, `get_icon_fix_css`의 `assetBase`에도 같은 접두를 반영하라.",
      "",
      "## 2. JSP 조각(.jspf) 인코딩",
      "",
      '- JSP include 조각(`.jspf`)은 `pageEncoding` 미선언 시 ISO-8859-1로 읽혀 한글이 깨진다 — 각 파일 머리에 `<%@ page pageEncoding="UTF-8" %>`를 선언하라.',
      "- `web.xml`의 `jsp-property-group`으로 전역 강제하는 방식은 EUC-KR 레거시 JSP를 500으로 깨뜨릴 수 있으니 혼합 인코딩 사이트에서는 파일별 선언이 안전하다.",
      "",
      "## 3. 레거시 헤더 include와 제목 위계(h1)",
      "",
      "- 레거시 공통 header include와 새 화면을 합칠 때 h1이 두 개가 되기 쉽다 — 로고를 h1로 감싼 레거시 헤더면 그 h1을 일반 요소로 바꾸고(킷 공통부 헤더의 로고 `h2.logo`는 그대로 둔다), 페이지 제목 h1은 `main` 안에 하나만 둔다 (`kwcag:6.4.2` 제목 위계). 조합한 페이지를 `validate_page`로 검사해 확인한다.",
      "",
      "## 4. 서블릿 컨테이너 기본 에러 페이지 교체",
      "",
      '- 서블릿 컨테이너(Tomcat 등)의 기본 에러 페이지는 `lang`이 `en`이고 스택트레이스를 노출한다 — `web.xml`에 `error-page`(404·500·`java.lang.Throwable`)를 등록해 `get_page_scaffold`로 만든 한국어 에러 화면(`lang="ko"`, 제목·안내·홈 링크)으로 보낸다. 스택트레이스는 화면에 출력하지 말고 로그로만 남긴다.',
    ].join("\n"),
  },
  tailwind: {
    uri: "krds://guides/tailwind",
    title: "Tailwind CSS × KRDS 공존 가이드",
    description: "prefix(tw) 설정, 무계층 utilities 로드, 클래스 이름 충돌, 62.5% rem 간격·폰트 보정",
    body: [
      "# Tailwind CSS × KRDS 공존 가이드",
      "",
      "## 1. 접두어(prefix)와 무계층 로드",
      "",
      "- Tailwind와 함께 쓸 때는 반드시 접두어를 건다:",
      "  ```css",
      '  @import "tailwindcss/theme.css" layer(theme) prefix(tw);',
      '  @import "tailwindcss/utilities.css";',
      "  ```",
      "- `utilities.css`는 layer 래핑 없이 로드한다 — 킷 CSS는 무계층이라 `@layer utilities`를 항상 이긴다.",
      "- Tailwind 클래스는 `tw:flex`·`tw:mt-4`처럼 쓴다.",
      "- 접두어가 없으면 KRDS 클래스 이름과 겹친다 — `contents`(`display:contents`로 본문 상자가 사라져 레이아웃 붕괴)·`border`·`outline`이 실측된 충돌이다.",
      "",
      "## 2. 사용 범위와 62.5% 루트 폰트 보정",
      "",
      "- 유틸리티는 자기 구획 여백·배치에만 쓰고 킷 컴포넌트 내부를 겨냥하지 않는다. 적용 여부는 `inspect_page`로 확인한다.",
      "- 킷은 루트 글자 크기를 62.5%(1rem=10px)로 두므로 Tailwind 간격 유틸리티가 기본 계산(0.25rem 단위)으로는 2.5px 단위로 줄어든다 — `@theme { --spacing: 0.4rem; }`로 4px 단위를 되찾는다.",
      "- 글자 크기는 Tailwind `text-*` 대신 킷 타이포그래피 토큰(`get_tokens`로 조회)을 쓴다 — `text-base`가 10px이 된다.",
    ].join("\n"),
  },
  styling: {
    uri: "krds://guides/styling",
    title: "KRDS 스타일·CSS·위젯 관례 가이드",
    description: "<link> 로드, 데모 레이아웃 클래스 금지, corrections 마커, 수식 클래스, :focus-visible",
    body: [
      "# KRDS 스타일·CSS·위젯 관례 가이드",
      "",
      "## 1. 킷 CSS 로드와 교정 파일",
      "",
      "- 스타일은 킷 CSS + 동봉 CSS를 그대로 로드한다. 시안이 있어도 색·타이포는 KRDS 토큰(`get_tokens`)을 따르고, 배치·구성만 시안에서 가져온다.",
      "- 킷 CSS는 JS import(번들러가 inline `<style>`로 주입) 대신 `<link>`로 로드하라 — 킷 JS가 외부 CSS 로드를 전제하고, inline 주입은 캐싱·검사에도 불리하다.",
      '- 이 서버가 처방한 교정 CSS(breadcrumb 폭 정렬, 셀렉트 색, 아이콘 경로 등)를 별도 파일·스타일로 둘 때는 `data-krds-a11y="corrections"` 속성을 붙여라 (`<link data-krds-a11y="corrections">` 또는 `<style data-krds-a11y="corrections">`). `validate_page`가 도구 처방분으로 인정해 킷 관례 검사에서 제외한다.',
      "- 커스텀 CSS는 자기 구획의 배치·여백까지만 — 킷 셀렉터(`.krds-*`, `form-group`, `input-group` 등)를 타겟해 덮어쓰지 않는다.",
      "",
      "## 2. 데모 전용 레이아웃 클래스와 수식 클래스 주의",
      "",
      "- 킷 데모/패턴 마크업의 레이아웃 클래스(`page-title-wrap`, `h-tit`, `conts-area` 등)는 데모 사이트 전용 CSS에만 있고 npm 킷 CSS에는 없다 — 그대로 베끼면 스타일이 안 먹어 여백·배치가 0이 된다. 페이지는 `get_page_scaffold` 템플릿으로 시작하라(필요한 레이아웃 CSS가 동봉돼 있다). 템플릿 밖 화면을 직접 짤 때는 레이아웃 클래스를 베끼지 말고 킷 컴포넌트 클래스(`.krds-*`)만 쓰거나 자기 CSS로 여백을 준 뒤 `inspect_page`로 적용을 확인한다.",
      "- 킷 마크업을 쓸 때는 기본형으로 시작한다. 데모에 붙은 수식 클래스(`bottom`, `top`, `small`, `line` 등)는 동작·모양을 바꾸는 변형 스위치라, 의미를 확인하지 않았으면 빼라 (예: `calendar-wrap`의 `bottom`은 달력이 위로 열리는 변형이다). 부품의 일부(헤더·라벨 영역 등)를 임의 마크업으로 대체하지 말고 킷 구조를 그대로 쓴다.",
      "",
      "## 3. 초점 링",
      "",
      "- 초점 링을 `:focus`로 그리지 말고 `:focus-visible`로 좁힌다. 그래야 마우스 클릭에는 링이 안 남고 키보드 사용자만 링을 본다. 초점 표시 자체를 없애면 안 된다(KWCAG 6.1.2).",
    ].join("\n"),
  },
  react: {
    uri: "krds://guides/react",
    title: "React(SPA) × KRDS 킷 가이드",
    description: "마운트 후 킷 JS 로드, CSS <link> 로드, 라우트 전환 뒤 화면 모듈 재초기화 훅",
    body: frameworkGuide("react")!,
  },
  nextjs: {
    uri: "krds://guides/nextjs",
    title: "Next.js × KRDS 킷 가이드",
    description: "SSR/하이드레이션 주의, next/link 내비게이션, 라우트 전환 초점 관리",
    body: frameworkGuide("nextjs")!,
  },
} as const;

export type StackGuideKey = keyof typeof STACK_GUIDES;

function renderComponentResource(id: string): string | undefined {
  const normalized = id.startsWith("krds:") ? id : `krds:${id}`;
  const c = byId.get(normalized);
  if (!c) return undefined;
  return [
    `# ${c.componentId} (${c.name})`,
    "",
    `- 자동 충족(보장) ${c.auto.length}건: ${c.auto.map((a) => itemLabel(a.kwcagId)).join(", ") || "없음"}`,
    `- 조건부(필수 입력·구현) ${c.conditional.length}건:`,
    ...(c.conditional.length > 0
      ? c.conditional.map((r) => `  - ${itemLabel(r.kwcagId)} — ${r.field}: ${r.rule}`)
      : ["  - 없음"]),
    `- 미확정 ${c.unresolved.length}건:`,
    ...(c.unresolved.length > 0
      ? c.unresolved.map((u) => `  - ${itemLabel(u.kwcagId)}: ${u.question}`)
      : ["  - 없음"]),
    "",
    `실제 마크업은 \`get_component({ componentId: "${c.componentId}" })\`로 요청하라.`,
  ].join("\n");
}

export function registerResources(server: McpServer): void {
  for (const [key, guide] of Object.entries(STACK_GUIDES)) {
    server.registerResource(
      `guide-${key}`,
      guide.uri,
      {
        title: guide.title,
        description: guide.description,
        mimeType: "text/markdown",
      },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: "text/markdown", text: guide.body }],
      }),
    );
  }

  server.registerResource(
    "component-spec",
    new ResourceTemplate("krds://components/{id}", {
      list: async () => ({
        resources: COMPONENT_MAPPINGS.map((c) => {
          const slug = c.componentId.replace(/^krds:/, "");
          return {
            uri: `krds://components/${slug}`,
            name: c.componentId,
            title: `${c.name} (${c.componentId}) 접근성 명세`,
            description: `자동 충족 ${c.auto.length} · 조건부 ${c.conditional.length} · 미확정 ${c.unresolved.length}`,
            mimeType: "text/markdown",
          };
        }),
      }),
    }),
    {
      title: "KRDS 컴포넌트 접근성 명세",
      description: "컴포넌트별 KWCAG 2.2 보장 항목·조건부 필수 입력 명세",
      mimeType: "text/markdown",
    },
    async (uri, variables) => {
      const rawId = Array.isArray(variables.id) ? variables.id[0] : variables.id;
      const body = rawId ? renderComponentResource(rawId) : undefined;
      if (!body) {
        throw new Error(`알 수 없는 컴포넌트 리소스: ${uri.href}`);
      }
      return {
        contents: [{ uri: uri.href, mimeType: "text/markdown", text: body }],
      };
    },
  );
}
