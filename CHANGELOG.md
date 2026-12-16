# Changelog

이 프로젝트의 릴리스 단위 변경 이력. [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/) 형식을 따른다.

## [0.3.0] - 2026-12-16

검사 속도·시각 확인·에이전트 생태계 연동과 CI 출력 형식을 확장했다.

### 추가

- **공유 Chromium 풀** — `validate_page`와 `inspect_page`가 유휴 타임아웃(기본 120초, `KRDS_A11Y_BROWSER_IDLE_MS`)이 있는 단일 브라우저를 재사용하고, 호출마다 독립된 `BrowserContext`로 상태를 격리한다. MCP 연결 종료 시 자동 정리한다
- **ARIA 접근성 트리 스냅샷** — `validate_page`가 Playwright `ariaSnapshot()` 결과를 리포트 마크다운(`## 접근성 트리`)과 원시 JSON(`results[0].ariaSnapshot`)에 함께 기록한다
- **`validate_page` 이미지 응답** — `includeScreenshot: "viewport" | "full"` 옵션으로 스크린샷을 MCP `image/png` 블록으로 직접 반환한다
- **MCP Resources 분리** — 스택별 가이드 5종(`krds://guides/jsp`, `tailwind`, `styling`, `react`, `nextjs`)과 컴포넌트 43종 명세(`krds://components/{id}`)를 MCP 리소스로 제공한다
- **Agent Skill (`SKILL.md`) 설치** — `init`이 `.agents/skills/krds-a11y/SKILL.md`를 생성·갱신한다(마커 밖 사용자 메모 보존)
- **Cursor · Gemini CLI 지원** — `init --agent <claude|codex|cursor|gemini|all>` 옵션과 `.cursor/`·`.gemini/` 폴더 자동 감지를 추가했다
- **`PreToolUse` UI 수정 추적** — `reports/`가 비어 있어도 해당 세션에서 UI 파일(`.html`, `.tsx`, `.jsp`, `.css` 등)을 수정했다면 Stop 훅이 미검사 종료를 차단한다(문서·백엔드 작업 오탐 없음)
- **`gate --format sarif`** — GitHub Code Scanning / CI 인라인 어노테이션 호환 SARIF 2.1.0 출력을 추가했다
- **MCP Streamable HTTP 모드 & Docker** — `krds-a11y-mcp serve` (또는 `--http`)로 원격 HTTP 서버(`/mcp`, `/health`)를 기동하고, Chromium을 내장한 `Dockerfile`을 제공한다

### 변경

- **`SERVER_INSTRUCTIONS` 경량화** — 매 세션 상시 주입 지침을 핵심 루프와 MCP 리소스 포인터 중심으로 압축해 컨텍스트 부담을 줄였다

## [0.2.1] - 2026-11-21

### 보안

- MCP SDK·zod 및 하위 의존성을 보안 수정 버전으로 갱신했다
- Node 지원 버전을 `^22.23.5 || ^24.22.3 || >=26.13.1`로 올렸다. 기존 Node 20 및 패치 이전 버전 사용자는 Node를 먼저 업데이트해야 한다
- 개발·CI 기준을 Node 22.23.5로 맞추고, `doctor`가 지원 범위 밖의 Node 버전을 오류로 안내한다

### CI

- 매일 오전 9시(KST)에 의존성 취약점을 검사하고 Critical·High·Moderate 수정과 보고서를 PR로 제안한다. 직접 머지해야 반영된다
- 보고서에 기본 브랜치와 PR의 검사 결과, 패키지 버전 변경, 해소된 보안 권고를 구분해 표시한다
- Renovate 설정을 추가했다. GitHub App을 연결하면 일반 의존성 업데이트 PR을 제안한다

## [0.2.0] - 2026-10-23

검사 오판을 고치고, 도구 응답과 설치 경험을 다듬었다. 기존 사용자에게 영향이 있는 변경은 "변경" 절에 모았다.

### 변경

- **init이 버전을 고정한다** — 서버와 훅을 `krds-a11y-mcp@0.2.0`처럼 설치한 버전으로 등록한다. 올리려면 `npx -y krds-a11y-mcp@latest init`을 다시 실행한다. 예전에 npx로 등록한 항목은 고정 버전으로 바뀐다
- **실패·거부 응답에 `isError`** — 필수 입력 누락, 모르는 id·변형·패턴, 검사 실행 실패
- **잘못된 입력을 거부한다** — 없는 `variant`, http(s)가 아닌 `url`, 범위를 벗어난 대기 시간
- **킷 버전을 정확히 고정한다** — `krds-uiux` 1.1.0. 다른 버전이 깔리면 경고한다
- **검사 기록 이름에 밀리초가 붙는다** — `validate-2026-10-23T01-02-03-004`. 예전 이름도 그대로 읽는다
- **로컬 파일 검사의 서빙 범위를 제한한다** — `filePath`·`html` 검사 중 띄우는 로컬 서버가 프로젝트 루트와 검사 파일 폴더 밖은 403으로 막는다. 그 밖의 자산을 불러오던 페이지는 검사 결과에 리소스 오류로 드러난다
- **playwright·@axe-core/playwright를 선택적 peerDependencies로 선언한다** — 검증한 버전(playwright 1.63, @axe-core/playwright 4.13) 이상을 권한다

### 추가

- `doctor` 명령 — Node 버전, git 루트, 같은 이름의 사용자·로컬 MCP 등록 충돌, 설치 항목, 킷, 검사 스택을 점검한다
- `--version` 명령
- 환경 변수 `KRDS_A11Y_GATE=off`로 Stop 훅 판정을 끈다(위반을 일부러 남긴 작업)
- init이 git 루트가 아닌 폴더, MCP 등록 충돌, 프로젝트에 킷이 없는 경우를 경고하고, 설치 명령을 패키지 매니저에 맞춰 안내한다
- Windows에서 서버를 `cmd /c npx`로 등록한다
- Claude Code 훅에 30초 시간 제한, PreToolUse 대상에 NotebookEdit
- `list_components`가 필수 입력의 필드명과 변형 이름을 보여 준다. `get_page_scaffold` 설명에 패턴 13종 이름을 싣는다
- 도구 annotations — 조회 도구는 읽기 전용, `validate_page`는 파일을 쓰고 지운다
- 오타로 보이는 컴포넌트·패턴·변형 이름에 가까운 이름을 제안한다
- 위젯 키보드 검사가 실패하면 `kbd-widget-check-failed`(확인필요)로 알린다
- `package.json`에 `engines`(Node 20 이상)와 `mcpName`, 공식 MCP Registry용 `server.json`
- README에 설치 단계, 업그레이드·제거, 문제 해결

### 수정

- 1초 안의 연속 검사가 앞 기록을 덮어쓰던 문제. 검사 시각을 끝난 뒤가 아니라 시작 시각으로 찍어, 검사 도중 고친 파일을 낡음으로 판정한다
- Windows에서 gate의 낡음 판정이 꺼지던 문제(경로 구분자)
- oklch·lab 같은 색 문법을 대비 측정이 읽지 못해 흰 바탕으로 계산하고 위반으로 확정하던 오탐. 반투명·읽지 못한 배경은 확인필요로 둔다
- `fieldset[disabled]` 안의 컨트롤을 비활성으로 보지 않던 문제
- 위젯 키보드 검사가 예외를 삼켜 통과로 내던 문제. 폼 안 제출 버튼은 펼침 버튼 검사에서 뺀다
- CSS 침투 측정 중 예외가 나면 규칙이 빠진 채 남던 문제. `@layer`·`@container` 안의 규칙도 본다
- pattern과 함께 준 `withCarousel`이 조용히 버려지던 문제 — 반영되지 않는다고 알린다
- 검사한 파일을 지운 화면이 Stop 훅을 계속 막던 문제 — "파일 없음"으로 구분하고 기록 정리를 안내한다
- Stop 훅이 상한을 넘겨 풀어 준 뒤에도 다음 턴마다 다시 막던 문제 — 세션 단위로 세고, 풀어 준 세션은 다시 막지 않는다
- html 문자열 검사가 만든 임시 폴더가 남던 문제

## [0.1.1] - 2026-10-16

문서와 CI만 바뀌었다. 도구 동작은 0.1.0과 같다.

### 문서

- README에 사용 예를 추가했다. 화면 흐름 문서 한 장과 요청 한 줄로 만든 Next.js 화면, 검사 결과, 데모 사이트 링크
- README 상단에 설치 방법을 안내했다. `npm i`가 아니라 `npx -y krds-a11y-mcp init`

### CI

- 테스트 전에 템플릿 미리보기를 생성한다
- TTS 테스트가 음성 엔진 없는 환경에서도 같은 결과를 낸다

## [0.1.0] - 2026-10-16

첫 공개 릴리스.

### 공급

- **컴포넌트 43종** — KRDS 공식 킷(krds-uiux) 마크업을 KWCAG 2.2 요건과 함께 공급한다. 레이블·대체 텍스트 같은 필수 입력을 채우지 않으면 마크업을 주지 않는다
- **생성 마크업 6종** — breadcrumb, pagination, radio_button, checkbox, text_input, select는 입력값을 교정본 구조에 넣은 마크업을 만든다(필수 표시·오류 상태·선택 상태 포함)
- **패턴 템플릿 13종** — 로그인 3·신청 5·검색 1·메인 1·서브 1·게시판 2. 공식 패턴 샘플의 접근성 문제를 교정했고, 게시판 2종은 하위 페이지 틀에 킷 부품을 조립했다
- **사이트 공통부 조립** — 정부 배너·헤더·푸터를 올바른 랜드마크 구조로 조립하고, 메뉴 트리·기관명·로고로 헤더를 만든다. include 조각 출력 지원
- **조립 지침과 킷 동작 정보** — 킷 결함이 알려진 부품의 교정본, 폼의 필수 표시·오류 연결, 킷 JS 상태 클래스·초기화, React·Next.js 라우트 전환 처방
- **디자인 토큰 검색, 아이콘 경로 교정 CSS**

### 검사

- **validate_page** — 렌더된 페이지를 axe로 검사해 KWCAG 33항목으로 번역하고, axe가 못 보는 부분은 직접 잰다
  - 명도 대비 실측, 키보드(실제 Tab 순회와 위젯 조작), 화면에 안 그려진 조작 요소, 레거시 CSS의 킷 침투
  - 사이트 공통부 누락, KRDS 사용 문제(부품 재발명·킷 스타일 조작·오류 연결 누락·모달 배치 등), 리소스 404·한글 깨짐
  - 위반 규칙별 교정 방법, 리포트·스크린샷 저장, 상호작용 뒤 상태 화면 검사, 화면 이름별 기록
- **inspect_page** — 요소의 색·배치·간격·폰트 적용을 실측 조회
- **자가진단 리포트** — 33항목 분류와 수동 확인 체크리스트·매뉴얼 13항목

### 강제

- **gate** — 검사 기록으로 위반 잔존·검사 낡음을 판정하는 명령 (종료 코드 0/1/2)
- **Stop 훅** — 위반이 남으면 AI의 작업 종료를 막고 교정을 지시한다
- **PreToolUse 훅** — 임시 검사 스크립트 생성과 킷 원본 수정을 막는다
- **init** — Claude Code·Codex 설정과 훅, 지시문을 한 번에 설치한다

### 알려진 제약

- 자동 판정은 접근성 이슈의 일부다. 심사 통과를 보장하지 않는다
- `codex exec`(비대화형)에서는 Codex 훅이 실행되지 않는다
- 상태 화면 검사는 click·press·fill·wait만 지원한다(셀렉트 선택 없음)
- 공통부 푸터의 기관 정보와 좌측 메뉴는 킷 데모 그대로라 콘텐츠로 바꿔야 한다
