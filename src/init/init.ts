// init — 소비 프로젝트에 설정 파일과 검사 강제 장치를 일괄 설치한다.
// 원칙: 멱등(재실행해도 중복 없음) + 기존 설정 보존(JSON은 파싱해 우리 항목만 추가,
// 파싱 실패 파일은 덮어쓰지 않고 건너뛰며 알린다).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import pkg from "../../package.json";
import { checkClaudeConflicts, checkGitRoot, checkNode, checkProjectKit, formatChecks, packageManager } from "./env-check.js";
import { buildCursorRuleFile, buildSkillBody, buildSkillFile, CURSOR_RULE_REL_PATH, SKILL_REL_PATH } from "./skill.js";

export type InitAgent = "claude" | "codex" | "cursor" | "gemini";
export type InitOptions = {
  /** 설치할 에이전트 목록 — 미지정이면 Claude Code·Codex 기본 설치 + 기존 .cursor/.gemini 폴더 자동 감지 */
  agents?: InitAgent[];
};

const PKG_NAME = pkg.name;
/**
 * 설치하는 설정은 이 버전으로 고정한다 — 서버·Stop 훅·PreToolUse 훅이 각자 "최신"을 받으면 세션 중 릴리스로
 * 판정 로직이 어긋나고, 매 훅마다 레지스트리 조회가 끼어 느려진다. 올릴 때는 새 버전으로 init을 다시 실행한다
 */
const PKG_SPEC = `${PKG_NAME}@${pkg.version}`;
/** 우리 패키지를 버전 무관하게 가리키는 npx 인자 — 재실행 시 고정 버전을 갱신할 대상 */
const OUR_SPEC = new RegExp(`^${PKG_NAME.replace(/[-]/g, "\\-")}(@[^\\s"]+)?$`);
const OUR_CMD = new RegExp(`npx -y ${PKG_NAME.replace(/[-]/g, "\\-")}(@[^\\s"]+)? (stop-hook|pretool-hook)`, "g");
/** Claude Code 훅 시간 제한(초) — npm이 느리거나 오프라인이면 기본 60초를 Edit마다 기다렸다 */
const HOOK_TIMEOUT = 30;

export type InitAction = "created" | "updated" | "unchanged" | "skipped";
export type InitItem = { path: string; action: InitAction; note?: string };

function readJson(path: string): { ok: true; data: Record<string, unknown> } | { ok: false } {
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    return data && typeof data === "object" && !Array.isArray(data)
      ? { ok: true, data }
      : { ok: false };
  } catch {
    return { ok: false };
  }
}

function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
}

/**
 * MCP 서버 실행 명령 — 네이티브 Windows는 셸 없이 spawn하면 npx.cmd를 찾지 못해 cmd /c로 감싼다
 */
export function serverCommand(platform: NodeJS.Platform = process.platform): { command: string; args: string[] } {
  return platform === "win32"
    ? { command: "cmd", args: ["/c", "npx", "-y", PKG_SPEC] }
    : { command: "npx", args: ["-y", PKG_SPEC] };
}

/** MCP JSON 설정 파일(.mcp.json · .cursor/mcp.json · .gemini/settings.json) — mcpServers.krds-a11y 추가 (다른 설정 보존) */
function initMcpJsonFile(cwd: string, rel: string): InitItem {
  const path = join(cwd, ...rel.split("/"));
  const entry = serverCommand();
  if (!existsSync(path)) {
    writeJson(path, { mcpServers: { "krds-a11y": entry } });
    return { path: rel, action: "created" };
  }
  const parsed = readJson(path);
  if (!parsed.ok) {
    return { path: rel, action: "skipped", note: "JSON 파싱 실패 — 직접 krds-a11y 서버를 추가하라" };
  }
  const servers = (parsed.data.mcpServers ??= {}) as Record<string, unknown>;
  const existing = servers["krds-a11y"] as { command?: unknown; args?: unknown } | undefined;
  if (existing) {
    if (JSON.stringify(existing) === JSON.stringify(entry)) {
      return { path: rel, action: "unchanged", note: "krds-a11y 서버가 이미 등록돼 있다" };
    }
    const ours = Array.isArray(existing.args) && existing.args.some((a) => typeof a === "string" && OUR_SPEC.test(a));
    if (!ours) {
      return { path: rel, action: "unchanged", note: "krds-a11y 이름으로 다른 설정이 등록돼 있다 — 이 패키지를 쓰려면 그 항목을 지우고 다시 실행하라" };
    }
    servers["krds-a11y"] = entry;
    writeJson(path, parsed.data);
    return { path: rel, action: "updated", note: `${PKG_SPEC}로 고정` };
  }
  servers["krds-a11y"] = entry;
  writeJson(path, parsed.data);
  return { path: rel, action: "updated" };
}

/** 훅 항목 — timeout은 Claude Code만 넣는다(Codex 훅 형식에 없는 키를 넣지 않는다) */
const hookCmd = (sub: string, timeout: boolean) => ({
  type: "command",
  command: `npx -y ${PKG_SPEC} ${sub}`,
  ...(timeout ? { timeout: HOOK_TIMEOUT } : {}),
});
const stopEntry = (timeout: boolean) => ({ hooks: [hookCmd("stop-hook", timeout)] });
const pretoolEntry = (matcher: string, timeout: boolean) => ({ matcher, hooks: [hookCmd("pretool-hook", timeout)] });

/**
 * 훅 파일에 Stop·PreToolUse 훅 추가 (기존 훅 보존). Claude Code(.claude/settings.json)와
 * Codex(.codex/hooks.json)는 hooks 구조가 같아 같은 함수로 쓴다 — 다른 것은 PreToolUse 대상뿐
 * (Codex의 파일 쓰기는 apply_patch).
 * 주의: 훅 command에 stderr 리다이렉트(2>)를 쓰면 차단 사유가 모델에 전달되지 않는다 — 실측 확인.
 */
function initHooksFile(cwd: string, rel: string, pretoolMatcher: string, timeout: boolean): InitItem {
  const path = join(cwd, ...rel.split("/"));
  if (!existsSync(path)) {
    writeJson(path, { hooks: { Stop: [stopEntry(timeout)], PreToolUse: [pretoolEntry(pretoolMatcher, timeout)] } });
    return { path: rel, action: "created" };
  }
  const parsed = readJson(path);
  if (!parsed.ok) {
    return { path: rel, action: "skipped", note: "JSON 파싱 실패 — 직접 stop-hook·pretool-hook을 등록하라" };
  }
  const hooks = (parsed.data.hooks ??= {}) as Record<string, unknown[]>;
  // 등록 여부는 서브커맨드 이름으로 본다 — 버전 고정(krds-a11y-mcp@x.y.z stop-hook)이나
  // 로컬 경로(node …/dist/index.js stop-hook)로 등록돼 있으면 패키지명 문자열이 달라 중복 등록되던 문제
  // (실측. Stop 훅이 둘이면 재시도 카운터가 두 번 올라 상한이 사실상 절반이 된다)
  const has = (event: string, sub: string): boolean =>
    (hooks[event] ?? []).some((entry) =>
      JSON.stringify(entry).match(new RegExp(`(krds-a11y|index\\.js)[^"]*\\s${sub}(\\s|")`)),
    );

  // npx로 등록한 우리 훅은 고정 버전을 이번 버전으로 맞춘다(로컬 경로 등록은 개발 설정이라 건드리지 않는다)
  const before = JSON.stringify(parsed.data);
  for (const event of ["Stop", "PreToolUse"]) {
    for (const entry of (hooks[event] ?? []) as { hooks?: { command?: string; timeout?: number }[] }[]) {
      for (const h of entry.hooks ?? []) {
        if (typeof h.command !== "string" || !h.command.match(OUR_CMD)) continue;
        h.command = h.command.replace(OUR_CMD, (_m, _v, sub: string) => `npx -y ${PKG_SPEC} ${sub}`);
        if (timeout && h.timeout === undefined) h.timeout = HOOK_TIMEOUT;
      }
    }
  }
  let changed = JSON.stringify(parsed.data) !== before;
  const pinned = changed;
  if (!has("Stop", "stop-hook")) {
    (hooks.Stop ??= []).push(stopEntry(timeout));
    changed = true;
  }
  if (!has("PreToolUse", "pretool-hook")) {
    (hooks.PreToolUse ??= []).push(pretoolEntry(pretoolMatcher, timeout));
    changed = true;
  }
  if (!changed) return { path: rel, action: "unchanged", note: "훅이 이미 등록돼 있다" };
  writeJson(path, parsed.data);
  return { path: rel, action: "updated", ...(pinned ? { note: `${PKG_SPEC}로 고정` } : {}) };
}

/**
 * .codex/config.toml — Codex MCP 서버 등록. TOML 파서 없이 표 단위로 덧붙인다: 등록이 이미 있으면
 * (표·따옴표·점 표기) 건드리지 않고, 없으면 끝에 표를 붙인다. TOML은 표 순서와 무관해 기존 내용을
 * 깨지 않는다 — 같은 표의 중복 정의만 피하면 된다
 */
function initCodexConfig(cwd: string): InitItem {
  const rel = ".codex/config.toml";
  const path = join(cwd, ".codex", "config.toml");
  const cmd = serverCommand();
  const block = `[mcp_servers.krds-a11y]\ncommand = "${cmd.command}"\nargs = [${cmd.args.map((a) => `"${a}"`).join(", ")}]\n`;
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, block);
    return { path: rel, action: "created" };
  }
  const body = readFileSync(path, "utf8");
  const registered =
    /^\s*\[\s*mcp_servers\.(krds-a11y|"krds-a11y")\s*\]/m.test(body) ||
    /^\s*mcp_servers\.(krds-a11y|"krds-a11y")\./m.test(body);
  if (registered) {
    // npx로 등록한 우리 패키지면 고정 버전만 맞춘다 — "krds-a11y-mcp" 또는 "krds-a11y-mcp@x.y.z"
    const pinRe = new RegExp(`"${PKG_NAME.replace(/[-]/g, "\\-")}(@[^"]+)?"`, "g");
    const next = body.replace(pinRe, `"${PKG_SPEC}"`);
    if (next === body) return { path: rel, action: "unchanged", note: "krds-a11y 서버가 이미 등록돼 있다" };
    writeFileSync(path, next);
    return { path: rel, action: "updated", note: `${PKG_SPEC}로 고정` };
  }
  writeFileSync(path, body.replace(/\n*$/, "\n\n") + block);
  return { path: rel, action: "updated" };
}

const MARK_BEGIN = "<!-- krds-a11y:begin -->";
const MARK_END = "<!-- krds-a11y:end -->";

const INSTRUCTIONS_BLOCK = [
  MARK_BEGIN,
  "## KRDS + 접근성 (krds-a11y MCP)",
  "",
  "- KRDS 페이지·컴포넌트는 직접 마크업하지 않는다 — 페이지는 get_page_scaffold, 부품은 get_component",
  "- 필수 입력(레이블·alt·페이지 제목)은 임의로 채우지 말고 사용자에게 실제 값을 묻는다",
  "- 접근성 검사는 validate_page, 색·배치·폰트 확인은 inspect_page — 자체 검사 스크립트를 만들지 않는다 (훅이 차단한다)",
  "- 킷 원본(node_modules/krds-uiux)을 수정하지 않는다 — 교정은 get_icon_fix_css와 자기 CSS 파일로",
  "- 작업을 끝내기 전에 validate_page로 재검사한다 — 위반이 남으면 Stop 훅이 종료를 차단한다",
  "- 검사 상태는 `npx krds-a11y-mcp gate`로 확인한다 (Claude Code·Codex 공통 — 훅이 같은 판정을 쓴다)",
  "- 세부 규칙은 MCP 연결 시 서버가 자동 전달한다 (이 블록은 MCP 미연결 도구용 보강)",
  MARK_END,
].join("\n");

/** CLAUDE.md·AGENTS.md — 마커 구간만 소유 (있으면 교체, 없으면 append — 사용자 내용 보존) */
function initInstructionFile(cwd: string, name: string): InitItem {
  const path = join(cwd, name);
  if (!existsSync(path)) {
    writeFileSync(path, INSTRUCTIONS_BLOCK + "\n");
    return { path: name, action: "created" };
  }
  const body = readFileSync(path, "utf8");
  const begin = body.indexOf(MARK_BEGIN);
  const end = body.indexOf(MARK_END);
  if (begin !== -1 && end !== -1 && end > begin) {
    const next = body.slice(0, begin) + INSTRUCTIONS_BLOCK + body.slice(end + MARK_END.length);
    if (next === body) return { path: name, action: "unchanged", note: "지시문이 최신이다" };
    writeFileSync(path, next);
    return { path: name, action: "updated", note: "마커 구간 갱신" };
  }
  writeFileSync(path, body.replace(/\n?$/, "\n\n") + INSTRUCTIONS_BLOCK + "\n");
  return { path: name, action: "updated", note: "지시문 블록 추가 (기존 내용 보존)" };
}

/** 마커 기반 규칙 파일(.agents/skills/krds-a11y/SKILL.md · .cursor/rules/krds-a11y.mdc) — 마커 구간만 갱신해 사용자 추가 메모를 보존한다 */
function initManagedRuleFile(
  cwd: string,
  rel: string,
  buildFull: (begin: string, end: string) => string,
  label: string,
): InitItem {
  const path = join(cwd, ...rel.split("/"));
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, buildFull(MARK_BEGIN, MARK_END));
    return { path: rel, action: "created" };
  }
  const body = readFileSync(path, "utf8");
  const managed = buildSkillBody(MARK_BEGIN, MARK_END);
  const begin = body.indexOf(MARK_BEGIN);
  const end = body.indexOf(MARK_END);
  if (begin !== -1 && end !== -1 && end > begin) {
    const next = body.slice(0, begin) + managed + body.slice(end + MARK_END.length);
    if (next === body) return { path: rel, action: "unchanged", note: `${label}이 최신이다` };
    writeFileSync(path, next);
    return { path: rel, action: "updated", note: `${label} 마커 구간 갱신` };
  }
  writeFileSync(path, body.replace(/\n?$/, "\n\n") + managed + "\n");
  return { path: rel, action: "updated", note: `${label} 블록 추가 (기존 내용 보존)` };
}

const VALID_AGENTS = new Set<InitAgent>(["claude", "codex", "cursor", "gemini"]);

export function parseInitArgs(argv: string[]): { agents?: InitAgent[]; help: boolean } | { error: string } {
  let help = false;
  const agents = new Set<InitAgent>();
  let explicit = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") {
      help = true;
    } else if (a === "--agent") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) return { error: "--agent 에는 값이 필요하다 (claude, codex, cursor, gemini, all)" };
      explicit = true;
      for (const token of v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
        if (token === "all") {
          for (const ag of VALID_AGENTS) agents.add(ag);
        } else if (VALID_AGENTS.has(token as InitAgent)) {
          agents.add(token as InitAgent);
        } else {
          return { error: `알 수 없는 에이전트: ${token} (허용: claude, codex, cursor, gemini, all)` };
        }
      }
    } else {
      return { error: `모르는 옵션: ${a}` };
    }
  }
  return { help, ...(explicit ? { agents: [...agents] } : {}) };
}

/** 전체 설치 — 항목별 결과를 반환한다. 실패해도 던지지 않고 skipped로 표기 */
export function runInit(cwd: string, opts?: InitOptions): InitItem[] {
  const selected = new Set<InitAgent>(
    opts?.agents ?? [
      "claude",
      "codex",
      ...(existsSync(join(cwd, ".cursor")) ? (["cursor"] as const) : []),
      ...(existsSync(join(cwd, ".gemini")) ? (["gemini"] as const) : []),
    ],
  );
  const items: InitItem[] = [];
  if (selected.has("claude")) {
    items.push(
      initMcpJsonFile(cwd, ".mcp.json"),
      initHooksFile(cwd, ".claude/settings.json", "Write|Edit|MultiEdit|NotebookEdit", true),
      initInstructionFile(cwd, "CLAUDE.md"),
    );
  }
  if (selected.has("codex") || selected.has("claude")) {
    items.push(initInstructionFile(cwd, "AGENTS.md"));
  }
  if (selected.has("codex")) {
    // Codex — Claude Code 항목 뒤에 붙인다 (결과 순서를 쓰는 기존 사용처 보호)
    items.push(
      initCodexConfig(cwd),
      initHooksFile(cwd, ".codex/hooks.json", "apply_patch|Edit|Write", false),
    );
  }
  items.push(initManagedRuleFile(cwd, SKILL_REL_PATH, buildSkillFile, "스킬"));
  if (selected.has("cursor")) {
    items.push(
      initMcpJsonFile(cwd, ".cursor/mcp.json"),
      initManagedRuleFile(cwd, CURSOR_RULE_REL_PATH, buildCursorRuleFile, "Cursor 규칙"),
    );
  }
  if (selected.has("gemini")) {
    items.push(initMcpJsonFile(cwd, ".gemini/settings.json"));
  }
  return items;
}

export const INIT_USAGE = [
  "사용법: krds-a11y-mcp init [--agent <claude|codex|cursor|gemini|all>]",
  "",
  "현재 폴더(프로젝트 루트에서 실행)에 설정 파일과 검사 강제 장치를 일괄 설치한다:",
  "  .mcp.json                         Claude Code MCP 서버 등록 (도구 9종 + 리소스)",
  "  .claude/settings.json             Stop 훅(위반 시 종료 차단) + PreToolUse 훅(금지 행동 차단)",
  "  CLAUDE.md · AGENTS.md             사용 규칙 지시문 (Codex 등 타 AI 도구 호환)",
  "  .codex/config.toml                Codex MCP 서버 등록",
  "  .codex/hooks.json                 Codex Stop 훅 + PreToolUse 훅 (Claude Code와 같은 차단)",
  "  .agents/skills/krds-a11y/SKILL.md 에이전트 스킬 정의 (점진적 가이드 로드)",
  "  .cursor/mcp.json · rules/*.mdc    Cursor MCP + 규칙 (--agent cursor 또는 .cursor/ 존재 시)",
  "  .gemini/settings.json             Gemini CLI MCP (--agent gemini 또는 .gemini/ 존재 시)",
  "",
  "옵션:",
  "  --agent <목록>   설치 대상 에이전트 지정 (쉼표 구분 또는 반복 가능; all이면 전체 설치)",
  "",
  "기존 파일은 보존하고 우리 항목만 추가한다. 재실행해도 중복되지 않는다.",
].join("\n");

const ACTION_KO: Record<InitAction, string> = {
  created: "생성",
  updated: "추가",
  unchanged: "이미 있음",
  skipped: "건너뜀",
};

export function runInitCli(argv: string[]): number {
  const parsed = parseInitArgs(argv);
  if ("error" in parsed) {
    console.error(`${parsed.error}\n\n${INIT_USAGE}`);
    return 64;
  }
  if (parsed.help) {
    console.log(INIT_USAGE);
    return 0;
  }
  const items = runInit(process.cwd(), parsed.agents ? { agents: parsed.agents } : undefined);
  console.log("krds-a11y 설치 결과\n");
  for (const i of items) {
    console.log(`- ${i.path}: ${ACTION_KO[i.action]}${i.note ? ` (${i.note})` : ""}`);
  }
  const skipped = items.filter((i) => i.action === "skipped");
  const cwd = process.cwd();
  const warnings = [checkNode(), checkGitRoot(cwd), ...checkClaudeConflicts(cwd), checkProjectKit(cwd)].filter((c) => c.level !== "ok");
  const pm = packageManager(cwd);
  console.log(
    [
      ...(warnings.length > 0 ? ["", "확인할 것:", formatChecks(warnings)] : []),
      "",
      "다음 단계:",
      `1. 페이지가 불러올 KRDS 킷: ${pm.add} krds-uiux@1.1.0 (킷을 직접 서빙하면 그 경로를 get_page_scaffold의 assetBase로)`,
      "2. 검사 도구(validate_page·inspect_page)까지 쓰려면 한 번만:",
      `   ${pm.addDev} playwright @axe-core/playwright && npx playwright install chromium`,
      "3. Claude Code를 재시작하고, 프로젝트 MCP 서버(krds-a11y) 사용을 승인하면 서버와 훅이 적용된다",
      "4. Codex를 쓴다면 처음 한 번: 이 프로젝트를 신뢰(trust)하고, Codex에서 /hooks로 krds-a11y 훅 2개를 승인하라.",
      "   승인 전에는 훅이 돌지 않는다. 훅 내용이 바뀌면(init 재실행으로 갱신 등) 다시 승인해야 한다.",
      "",
      `설정은 ${pkg.name}@${pkg.version}로 고정됐다. 새 버전으로 올릴 때는 \`npx -y ${pkg.name}@latest init\`을 다시 실행한다.`,
      "설치 상태와 환경은 언제든 `npx -y krds-a11y-mcp doctor`로 점검한다.",
      ...(skipped.length > 0
        ? ["", `⚠️ 건너뛴 파일 ${skipped.length}개는 손으로 반영해야 한다 (위 표기 참조)`]
        : []),
    ].join("\n"),
  );
  return skipped.length > 0 ? 1 : 0;
}
