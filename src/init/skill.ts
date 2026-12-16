// Agent Skill (SKILL.md) — 크로스-에이전트 표준 스킬 정의.
// Claude Code·Codex·Antigravity·OpenCode 등 SKILL.md를 읽는 에이전트가
// KRDS UI 작업 시에만 절차와 MCP 리소스 포인터를 점진적으로 로드한다.
export const SKILL_REL_PATH = ".agents/skills/krds-a11y/SKILL.md";

const FRONTMATTER = [
  "---",
  "name: krds-a11y",
  "description: KRDS 공공 웹 페이지·컴포넌트를 KWCAG 2.2 접근성 요건에 맞춰 생성하고 브라우저 재검사로 완료를 검증할 때 사용한다.",
  "---",
].join("\n");

export function buildSkillBody(markBegin: string, markEnd: string): string {
  return [
    markBegin,
    "# KRDS + KWCAG 2.2 작업 절차",
    "",
    "## 1. 공급 (직접 마크업 금지)",
    "- 새 페이지: `get_page_scaffold` (공통 레이아웃이 없으면 `withSiteChrome: true`, 있으면 중복 조립 금지)",
    "- 개별 부품: `list_components` → `get_component` (필수 입력값은 임의로 채우지 말고 사용자에게 확인)",
    "- 스타일 토큰·아이콘 교정: `get_tokens`, `get_icon_fix_css` (`data-krds-a11y=\"corrections\"` 속성 유지)",
    "",
    "## 2. 스택별 가이드 (필요할 때만 MCP 리소스 읽기)",
    "- JSP·서블릿·Tomcat: `krds://guides/jsp`",
    "- Tailwind CSS 공존: `krds://guides/tailwind`",
    "- CSS 로드·수식 클래스·초점 링 관례: `krds://guides/styling`",
    "- React / Next.js SPA: `krds://guides/react`, `krds://guides/nextjs` (또는 `get_framework_guide`)",
    "- 컴포넌트별 KWCAG 명세: `krds://components/{id}`",
    "",
    "## 3. 검증 및 완료 기준",
    "- 구현·수정 뒤 `validate_page`로 브라우저 재검사 (dev 서버 url은 `sourceDir` 필수, 멀티모달 확인 시 `includeScreenshot: \"full\"`)",
    "- 시각·폰트·여백 실측은 `inspect_page` (임시 검사 스크립트 생성 금지, 킷 원본 수정 금지)",
    "- 공통 레이아웃/CSS 수정 시 `reports/SUMMARY.md`에 기록된 모든 화면을 재검사",
    "- 최종 확인: `npx krds-a11y-mcp gate` 통과(위반 0) + 스크린샷/ARIA 스냅샷 확인 + 수동 체크리스트 전달",
    markEnd,
  ].join("\n");
}

export function buildSkillFile(markBegin: string, markEnd: string): string {
  return `${FRONTMATTER}\n\n${buildSkillBody(markBegin, markEnd)}\n`;
}

export const CURSOR_RULE_REL_PATH = ".cursor/rules/krds-a11y.mdc";

const CURSOR_FRONTMATTER = [
  "---",
  "description: KRDS 공공 웹 페이지·컴포넌트 생성 및 KWCAG 2.2 접근성 검사 규칙",
  'globs: "**/*.{html,htm,jsx,tsx,vue,svelte,jsp,jspf,css,scss}"',
  "alwaysApply: false",
  "---",
].join("\n");

export function buildCursorRuleFile(markBegin: string, markEnd: string): string {
  return `${CURSOR_FRONTMATTER}\n\n${buildSkillBody(markBegin, markEnd)}\n`;
}
