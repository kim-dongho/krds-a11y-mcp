// PreToolUse UI 수정 추적 → Stop 훅 미검사 사각지대 해소 테스트
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { recordHookUiEdits } from "../src/gate/pretool-hook.js";
import { runStopHook } from "../src/gate/stop-hook.js";
import { clearUiDirty, isUiFile, readUiDirty } from "../src/gate/ui-tracker.js";

const tempDirs: string[] = [];
function makeTmp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("isUiFile", () => {
  it("프로젝트 안의 화면·스타일 소스만 true로 분류한다", () => {
    expect(isUiFile("/proj/src/pages/Login.tsx", "/proj")).toBe(true);
    expect(isUiFile("/proj/webapp/WEB-INF/views/main.jsp", "/proj")).toBe(true);
    expect(isUiFile("/proj/public/index.html", "/proj")).toBe(true);
    expect(isUiFile("/proj/src/styles/custom.css", "/proj")).toBe(true);
    expect(isUiFile("/proj/src/App.vue", "/proj")).toBe(true);
  });

  it("문서·백엔드·테스트·빌드 산출물·프로젝트 밖 경로는 false (오탐 방지)", () => {
    expect(isUiFile("/proj/README.md", "/proj")).toBe(false);
    expect(isUiFile("/proj/src/utils/math.ts", "/proj")).toBe(false);
    expect(isUiFile("/proj/src/pages/Login.test.tsx", "/proj")).toBe(false);
    expect(isUiFile("/proj/tests/Login.tsx", "/proj")).toBe(false);
    expect(isUiFile("/proj/dist/index.html", "/proj")).toBe(false);
    expect(isUiFile("/proj/reports/form/page.html", "/proj")).toBe(false);
    expect(isUiFile("/tmp/other.html", "/proj")).toBe(false);
  });
});

describe("PreToolUse → Stop 훅 연동 (미검사 UI 수정 차단)", () => {
  it("reports가 비어 있어도 세션 내 UI 파일을 수정했으면 Stop 훅이 차단한다", () => {
    const root = makeTmp("ui-track-proj-");
    const stateDir = makeTmp("ui-track-state-");

    const tracked = recordHookUiEdits(
      { tool_name: "Write", tool_input: { file_path: join(root, "src/app/page.tsx") }, session_id: "sess-1" },
      { CLAUDE_PROJECT_DIR: root },
      root,
      stateDir,
    );
    expect(tracked).toEqual(["src/app/page.tsx"]);

    const err: string[] = [];
    const code = runStopHook(
      { dir: "reports", maxRetries: 2 },
      (s) => err.push(s),
      root,
      "sess-1",
      { KRDS_A11Y_STATE_DIR: stateDir },
    );
    expect(code).toBe(2);
    expect(err.join(" ")).toContain("src/app/page.tsx");
    expect(err.join(" ")).toContain("validate_page");
    expect(err.join(" ")).toContain("1/2");

    // 다른 세션은 영향받지 않는다
    const otherCode = runStopHook(
      { dir: "reports", maxRetries: 2 },
      () => {},
      root,
      "sess-2",
      { KRDS_A11Y_STATE_DIR: stateDir },
    );
    expect(otherCode).toBe(0);
  });

  it("Codex apply_patch로 UI 파일을 수정한 경우도 추적하고, 상한 초과 시 세션 해제로 무한 루프를 막는다", () => {
    const root = makeTmp("ui-track-codex-");
    const stateDir = makeTmp("ui-track-codex-state-");

    const patch = "*** Begin Patch\n*** Add File: src/views/form.html\n+<main></main>\n*** End Patch";
    const tracked = recordHookUiEdits(
      { tool_name: "apply_patch", tool_input: { command: patch }, cwd: root, session_id: "codex-1" },
      {},
      root,
      stateDir,
    );
    expect(tracked).toEqual(["src/views/form.html"]);

    const env = { KRDS_A11Y_STATE_DIR: stateDir };
    const run = () => runStopHook({ dir: "reports", maxRetries: 2 }, () => {}, root, "codex-1", env);
    expect([run(), run(), run(), run()]).toEqual([2, 2, 0, 0]);
  });

  it("비-UI 파일만 수정한 세션은 오탐 없이 허용한다", () => {
    const root = makeTmp("ui-track-docs-");
    const stateDir = makeTmp("ui-track-docs-state-");

    const tracked = recordHookUiEdits(
      { tool_name: "Edit", tool_input: { file_path: join(root, "README.md") }, session_id: "docs-1" },
      { CLAUDE_PROJECT_DIR: root },
      root,
      stateDir,
    );
    expect(tracked).toEqual([]);
    expect(readUiDirty(root, "docs-1", Date.now(), stateDir)).toBeUndefined();

    const code = runStopHook(
      { dir: "reports", maxRetries: 5 },
      () => {},
      root,
      "docs-1",
      { KRDS_A11Y_STATE_DIR: stateDir },
    );
    expect(code).toBe(0);
  });

  it("clearUiDirty(root) 호출 후에는 Stop 훅이 더 이상 미검사 차단을 하지 않는다", () => {
    const root = makeTmp("ui-track-clear-");
    const stateDir = makeTmp("ui-track-clear-state-");

    recordHookUiEdits(
      { tool_name: "Write", tool_input: { file_path: join(root, "public/login.html") }, session_id: "s1" },
      { CLAUDE_PROJECT_DIR: root },
      root,
      stateDir,
    );
    clearUiDirty(root, undefined, stateDir);
    expect(readUiDirty(root, "s1", Date.now(), stateDir)).toBeUndefined();

    const code = runStopHook(
      { dir: "reports", maxRetries: 5 },
      () => {},
      root,
      "s1",
      { KRDS_A11Y_STATE_DIR: stateDir },
    );
    expect(code).toBe(0);
  });
});
