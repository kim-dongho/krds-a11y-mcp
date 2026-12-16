// UI 파일 수정 추적기 — PreToolUse가 세션 내 UI 수정 사실을 기록하고,
// Stop 훅이 "화면을 수정했지만 validate_page를 한 번도 실행하지 않은" 사각지대를 잡는다.
// 상태 파일은 프로젝트 폴더 밖(os.tmpdir)에 두어 사용자의 git working tree를 오염시키지 않는다.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { isInside } from "./project-root.js";

const UI_EXT = /\.(html?|jsx|tsx|vue|svelte|jspf?|ejs|hbs|css|scss|sass|less)$/i;
const TEST_FILE = /\.(test|spec)\.[^.]+$/i;
const IGNORED_SEGMENTS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  "target",
  "coverage",
  "reports",
  "tests",
  "__tests__",
  ".claude",
  ".codex",
  ".agents",
]);

/** session_id가 없는 환경에서 오래된 기록이 다음 세션에 남지 않도록 하는 유효 시간(2시간) */
const NO_SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_TRACKED_FILES = 20;

export type UiDirtyState = {
  files: string[];
  updatedAt: number;
  session?: string;
  retries: number;
  released?: boolean;
};

function defaultStateDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.KRDS_A11Y_STATE_DIR?.trim() || join(tmpdir(), "krds-a11y-ui-dirty");
}

function rootPrefix(root: string): string {
  return createHash("sha256").update(resolve(root)).digest("hex").slice(0, 16);
}

function sessionKey(session?: string): string {
  if (!session) return "default";
  return createHash("sha256").update(session).digest("hex").slice(0, 12);
}

function statePath(root: string, session?: string, stateDir: string = defaultStateDir()): string {
  return join(stateDir, `${rootPrefix(root)}-${sessionKey(session)}.json`);
}

/** 프로젝트 안의 실제 화면·스타일 소스 파일인지 판정한다 (테스트·빌드·문서·설정 제외) */
export function isUiFile(filePath: string, root: string): boolean {
  const absRoot = resolve(root);
  const absFile = resolve(absRoot, filePath);
  if (!isInside(absRoot, absFile)) return false;
  const rel = relative(absRoot, absFile).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..")) return false;
  const segments = rel.split("/");
  if (segments.some((s) => IGNORED_SEGMENTS.has(s))) return false;
  const name = basename(absFile);
  if (TEST_FILE.test(name)) return false;
  return UI_EXT.test(name);
}

/** PreToolUse가 허용한 쓰기 경로 중 UI 파일이 있으면 세션 상태에 기록한다 */
export function recordUiEdits(
  root: string,
  filePaths: string[],
  session?: string,
  now: number = Date.now(),
  stateDir: string = defaultStateDir(),
): string[] {
  const absRoot = resolve(root);
  const matched = filePaths
    .filter((p) => isUiFile(p, absRoot))
    .map((p) => relative(absRoot, resolve(absRoot, p)).replace(/\\/g, "/"));
  if (matched.length === 0) return [];

  const file = statePath(absRoot, session, stateDir);
  const prev = readUiDirty(absRoot, session, now, stateDir);
  const merged = [...new Set([...(prev?.files ?? []), ...matched])].slice(0, MAX_TRACKED_FILES);
  const next: UiDirtyState = {
    files: merged,
    updatedAt: now,
    ...(session ? { session } : {}),
    // 새 UI 수정이 일어나면 이전 차단 횟수를 유지하되, 이미 풀어 준 세션도 새 수정이면 기록은 갱신한다
    retries: prev?.retries ?? 0,
    ...(prev?.released ? { released: true } : {}),
  };
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(file, JSON.stringify(next));
  return matched;
}

/** 현재 세션에 미검사 UI 수정 기록이 있는지 읽는다 */
export function readUiDirty(
  root: string,
  session?: string,
  now: number = Date.now(),
  stateDir: string = defaultStateDir(),
): UiDirtyState | undefined {
  const file = statePath(root, session, stateDir);
  if (!existsSync(file)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<UiDirtyState>;
    if (!Array.isArray(parsed.files) || parsed.files.length === 0) return undefined;
    if (typeof parsed.updatedAt !== "number") return undefined;
    // 세션 ID가 없는 경우에만 오래된 기록을 만료시킨다
    if (!session && now - parsed.updatedAt > NO_SESSION_TTL_MS) {
      rmSync(file, { force: true });
      return undefined;
    }
    return {
      files: parsed.files.filter((x): x is string => typeof x === "string"),
      updatedAt: parsed.updatedAt,
      ...(typeof parsed.session === "string" ? { session: parsed.session } : {}),
      retries: Number.isInteger(parsed.retries) && (parsed.retries as number) >= 0 ? (parsed.retries as number) : 0,
      ...(parsed.released ? { released: true } : {}),
    };
  } catch {
    return undefined;
  }
}

export function updateUiDirtyState(
  root: string,
  session: string | undefined,
  state: UiDirtyState,
  stateDir: string = defaultStateDir(),
): void {
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(statePath(root, session, stateDir), JSON.stringify(state));
}

/**
 * UI 수정 추적 기록을 지운다.
 * session을 주면 그 세션만, 생략하면 해당 프로젝트 루트의 모든 세션 기록을 정리한다
 * (validate_page는 MCP 서버 안에서 돌아 훅의 session_id를 알지 못하므로 전체 정리한다).
 */
export function clearUiDirty(
  root: string,
  session?: string,
  stateDir: string = defaultStateDir(),
): void {
  if (!existsSync(stateDir)) return;
  if (session) {
    rmSync(statePath(root, session, stateDir), { force: true });
    return;
  }
  const prefix = `${rootPrefix(root)}-`;
  try {
    for (const name of readdirSync(stateDir)) {
      if (name.startsWith(prefix) && name.endsWith(".json")) {
        rmSync(join(stateDir, name), { force: true });
      }
    }
  } catch {
    /* 정리 실패는 본 흐름에 영향 없음 */
  }
}
