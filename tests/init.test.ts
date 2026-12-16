// init의 두 원칙을 고정한다: 멱등(재실행 무중복) + 기존 설정 보존(깨진 JSON은 건너뜀).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import pkg from "../package.json";
import { parseInitArgs, runInit, serverCommand } from "../src/init/init.js";

const SPEC = `krds-a11y-mcp@${pkg.version}`;

let tmp: string;
function freshDir(): string {
  tmp = mkdtempSync(join(tmpdir(), "init-test-"));
  return tmp;
}
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function json(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8"));
}

describe("runInit — 빈 프로젝트", () => {
  it("7개 파일을 생성하고 전부 created", () => {
    const cwd = freshDir();
    const items = runInit(cwd);
    expect(items.map((i) => i.action)).toEqual([
      "created",
      "created",
      "created",
      "created",
      "created",
      "created",
      "created",
    ]);

    expect(json(join(cwd, ".mcp.json"))).toHaveProperty("mcpServers.krds-a11y");
    const settings = json(join(cwd, ".claude", "settings.json")) as {
      hooks: { Stop: unknown[]; PreToolUse: unknown[] };
    };
    expect(JSON.stringify(settings.hooks.Stop)).toContain("stop-hook");
    expect(JSON.stringify(settings.hooks.PreToolUse)).toContain("pretool-hook");
    // stderr 리다이렉트 금지 — 차단 사유 전달 통로 (실측)
    expect(JSON.stringify(settings)).not.toContain("2>");
    expect(readFileSync(join(cwd, "CLAUDE.md"), "utf8")).toContain("krds-a11y:begin");
    expect(readFileSync(join(cwd, "AGENTS.md"), "utf8")).toContain("validate_page");
    const skill = readFileSync(join(cwd, ".agents", "skills", "krds-a11y", "SKILL.md"), "utf8");
    expect(skill).toContain("name: krds-a11y");
    expect(skill).toContain("krds://guides/jsp");
  });

  it("재실행하면 전부 unchanged (멱등)", () => {
    const cwd = freshDir();
    runInit(cwd);
    const second = runInit(cwd);
    expect(second.every((i) => i.action === "unchanged")).toBe(true);
  });
});

describe("runInit — 기존 설정 보존", () => {
  it(".mcp.json의 다른 서버를 보존", () => {
    const cwd = freshDir();
    writeFileSync(
      join(cwd, ".mcp.json"),
      JSON.stringify({ mcpServers: { other: { command: "foo" } } }),
    );
    runInit(cwd);
    const d = json(join(cwd, ".mcp.json")) as { mcpServers: Record<string, unknown> };
    expect(d.mcpServers.other).toEqual({ command: "foo" });
    expect(d.mcpServers["krds-a11y"]).toBeDefined();
  });

  it("settings.json의 기존 훅·설정을 보존하고 우리 훅만 추가", () => {
    const cwd = freshDir();
    mkdirSync(join(cwd, ".claude"), { recursive: true });
    writeFileSync(
      join(cwd, ".claude", "settings.json"),
      JSON.stringify({
        permissions: { allow: ["Bash(ls:*)"] },
        hooks: { Stop: [{ hooks: [{ type: "command", command: "echo bye" }] }] },
      }),
    );
    runInit(cwd);
    const d = json(join(cwd, ".claude", "settings.json")) as {
      permissions: unknown;
      hooks: { Stop: unknown[]; PreToolUse: unknown[] };
    };
    expect(d.permissions).toEqual({ allow: ["Bash(ls:*)"] });
    expect(d.hooks.Stop).toHaveLength(2);
    expect(JSON.stringify(d.hooks.Stop[0])).toContain("echo bye");
  });

  it("CLAUDE.md의 사용자 내용을 보존하고 블록을 append, 재실행 시 블록만 교체", () => {
    const cwd = freshDir();
    writeFileSync(join(cwd, "CLAUDE.md"), "# 내 프로젝트\n\n내 규칙\n");
    const first = runInit(cwd);
    expect(first[2]!.action).toBe("updated");
    const body = readFileSync(join(cwd, "CLAUDE.md"), "utf8");
    expect(body).toContain("# 내 프로젝트");
    expect(body).toContain("krds-a11y:begin");
    // 마커 구간이 이미 있으면 중복 추가가 아니라 unchanged
    expect(runInit(cwd)[2]!.action).toBe("unchanged");
    expect(readFileSync(join(cwd, "CLAUDE.md"), "utf8").match(/krds-a11y:begin/g)).toHaveLength(1);
  });

  it("깨진 JSON은 덮어쓰지 않고 skipped", () => {
    const cwd = freshDir();
    writeFileSync(join(cwd, ".mcp.json"), "{ 깨짐");
    const items = runInit(cwd);
    expect(items[0]).toMatchObject({ path: ".mcp.json", action: "skipped" });
    expect(readFileSync(join(cwd, ".mcp.json"), "utf8")).toBe("{ 깨짐");
  });
});

describe("훅 중복 등록", () => {
  it("다른 버전·로컬 경로로 등록된 훅이 있으면 훅을 또 붙이지 않고, npx 등록은 이번 버전으로 고정한다", () => {
    const cwd = freshDir();
    mkdirSync(join(cwd, ".claude"), { recursive: true });
    writeFileSync(
      join(cwd, ".claude", "settings.json"),
      JSON.stringify({
        hooks: {
          Stop: [{ hooks: [{ type: "command", command: "npx -y krds-a11y-mcp@x.y.z stop-hook" }] }],
          PreToolUse: [{ matcher: "Write|Edit", hooks: [{ type: "command", command: "node /x/dist/index.js pretool-hook" }] }],
        },
      }),
    );
    const item = runInit(cwd)[1]!;
    expect(item.action).toBe("updated");
    const d = json(join(cwd, ".claude", "settings.json")) as { hooks: { Stop: unknown[]; PreToolUse: unknown[] } };
    expect(d.hooks.Stop).toHaveLength(1);
    expect(d.hooks.PreToolUse).toHaveLength(1);
    expect(JSON.stringify(d.hooks.Stop)).toContain(`${SPEC} stop-hook`);
    expect(JSON.stringify(d.hooks.PreToolUse)).toContain("node /x/dist/index.js pretool-hook"); // 로컬 경로는 그대로
    expect(runInit(cwd)[1]!.action).toBe("unchanged");
  });
});

describe("버전 고정·Windows·훅 시간 제한", () => {
  it("서버·훅을 이번 버전으로 고정하고, Claude Code 훅에만 timeout을 둔다", () => {
    const cwd = freshDir();
    runInit(cwd);
    expect(JSON.stringify(json(join(cwd, ".mcp.json")))).toContain(SPEC);
    const claude = JSON.stringify(json(join(cwd, ".claude", "settings.json")));
    expect(claude).toContain(`npx -y ${SPEC} stop-hook`);
    expect(claude).toContain('"timeout":30');
    expect(JSON.stringify(json(join(cwd, ".codex", "hooks.json")))).not.toContain("timeout");
  });

  it("예전 버전으로 등록된 .mcp.json은 고정을 갱신하고, 다른 패키지 등록은 건드리지 않는다", () => {
    const cwd = freshDir();
    writeFileSync(join(cwd, ".mcp.json"), JSON.stringify({ mcpServers: { "krds-a11y": { command: "npx", args: ["-y", "krds-a11y-mcp@0.0.1"] } } }));
    expect(runInit(cwd)[0]!.action).toBe("updated");
    expect(JSON.stringify(json(join(cwd, ".mcp.json")))).toContain(SPEC);

    const other = freshDir();
    writeFileSync(join(other, ".mcp.json"), JSON.stringify({ mcpServers: { "krds-a11y": { command: "npx", args: ["-y", "@corp/krds-a11y-mcp"] } } }));
    const item = runInit(other)[0]!;
    expect(item.action).toBe("unchanged");
    expect(item.note).toContain("다른 설정");
  });

  it("Windows는 cmd /c npx로 서버를 띄운다", () => {
    expect(serverCommand("win32")).toEqual({ command: "cmd", args: ["/c", "npx", "-y", SPEC] });
    expect(serverCommand("darwin")).toEqual({ command: "npx", args: ["-y", SPEC] });
  });
});

describe("Codex 설정 (codex-support)", () => {
  it("빈 프로젝트에 .codex/config.toml과 .codex/hooks.json을 만든다", () => {
    const cwd = freshDir();
    const items = runInit(cwd);
    expect(items.map((i) => i.path)).toContain(".codex/config.toml");
    expect(items.map((i) => i.path)).toContain(".codex/hooks.json");
    const toml = readFileSync(join(cwd, ".codex", "config.toml"), "utf8");
    expect(toml).toContain("[mcp_servers.krds-a11y]");
    expect(toml).toContain(`args = ["-y", "${SPEC}"]`);
    const hooks = json(join(cwd, ".codex", "hooks.json")) as { hooks: { Stop: unknown[]; PreToolUse: { matcher: string }[] } };
    expect(JSON.stringify(hooks.hooks.Stop)).toContain("stop-hook");
    expect(hooks.hooks.PreToolUse[0]!.matcher).toContain("apply_patch");
  });

  it("config.toml의 기존 내용을 보존하고 표를 덧붙이며, 재실행은 멱등", () => {
    const cwd = freshDir();
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    writeFileSync(join(cwd, ".codex", "config.toml"), 'model = "o3"\n\n[mcp_servers.other]\ncommand = "foo"\n');
    runInit(cwd);
    const toml = readFileSync(join(cwd, ".codex", "config.toml"), "utf8");
    expect(toml).toContain('model = "o3"');
    expect(toml).toContain("[mcp_servers.other]");
    expect(toml.match(/\[mcp_servers\.krds-a11y\]/g)).toHaveLength(1);
    runInit(cwd);
    expect(readFileSync(join(cwd, ".codex", "config.toml"), "utf8")).toBe(toml);
  });

  it("따옴표·점 표기로 이미 등록돼 있으면 건드리지 않는다", () => {
    for (const existing of ['[mcp_servers."krds-a11y"]\ncommand = "node"\n', 'mcp_servers.krds-a11y.command = "node"\n']) {
      const cwd = freshDir();
      mkdirSync(join(cwd, ".codex"), { recursive: true });
      writeFileSync(join(cwd, ".codex", "config.toml"), existing);
      const item = runInit(cwd).find((i) => i.path === ".codex/config.toml")!;
      expect(item.action).toBe("unchanged");
      expect(readFileSync(join(cwd, ".codex", "config.toml"), "utf8")).toBe(existing);
    }
  });

  it("hooks.json의 기존 훅을 보존하고, 깨진 JSON은 건너뛴다", () => {
    const cwd = freshDir();
    mkdirSync(join(cwd, ".codex"), { recursive: true });
    writeFileSync(join(cwd, ".codex", "hooks.json"), JSON.stringify({ description: "mine", hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }] } }));
    runInit(cwd);
    const d = json(join(cwd, ".codex", "hooks.json")) as { description: string; hooks: Record<string, unknown[]> };
    expect(d.description).toBe("mine");
    expect(d.hooks.SessionStart).toHaveLength(1);
    expect(d.hooks.Stop).toHaveLength(1);
    const cwd2 = freshDir();
    mkdirSync(join(cwd2, ".codex"), { recursive: true });
    writeFileSync(join(cwd2, ".codex", "hooks.json"), "{ 깨짐");
    expect(runInit(cwd2).find((i) => i.path === ".codex/hooks.json")!.action).toBe("skipped");
  });
});

describe("Agent Skill (SKILL.md) 설치", () => {
  it("사용자 추가 메모를 보존하고 마커 구간만 갱신하며 재실행은 멱등", () => {
    const cwd = freshDir();
    runInit(cwd);
    const skillPath = join(cwd, ".agents", "skills", "krds-a11y", "SKILL.md");
    const before = readFileSync(skillPath, "utf8");
    // 마커 구간 내용을 구버전처럼 바꾼 뒤 사용자 메모를 덧붙인다
    const edited = before.replace("# KRDS + KWCAG 2.2 작업 절차", "# 구버전") + "\n## 프로젝트 메모\n내 메모\n";
    writeFileSync(skillPath, edited);

    const second = runInit(cwd).find((i) => i.path === ".agents/skills/krds-a11y/SKILL.md")!;
    expect(second.action).toBe("updated");
    const after = readFileSync(skillPath, "utf8");
    expect(after).toContain("# KRDS + KWCAG 2.2 작업 절차");
    expect(after).toContain("## 프로젝트 메모\n내 메모");

    const third = runInit(cwd).find((i) => i.path === ".agents/skills/krds-a11y/SKILL.md")!;
    expect(third.action).toBe("unchanged");
  });
});

describe("Cursor · Gemini CLI 지원 (--agent 및 자동 감지)", () => {
  it("parseInitArgs: --agent 쉼표 구분·반복·all·오류 처리", () => {
    expect(parseInitArgs([])).toEqual({ help: false });
    expect(parseInitArgs(["--agent", "cursor,gemini"])).toEqual({ help: false, agents: ["cursor", "gemini"] });
    expect(parseInitArgs(["--agent", "all"])).toEqual({
      help: false,
      agents: ["claude", "codex", "cursor", "gemini"],
    });
    expect(parseInitArgs(["--agent", "unknown"])).toHaveProperty("error");
    expect(parseInitArgs(["--agent"])).toHaveProperty("error");
  });

  it(".cursor/ · .gemini/ 폴더가 이미 있으면 기본 init이 자동 감지해 설정을 추가한다", () => {
    const cwd = freshDir();
    mkdirSync(join(cwd, ".cursor"), { recursive: true });
    mkdirSync(join(cwd, ".gemini"), { recursive: true });
    writeFileSync(join(cwd, ".gemini", "settings.json"), JSON.stringify({ theme: "dark" }));

    const items = runInit(cwd);
    const paths = items.map((i) => i.path);
    expect(paths).toContain(".cursor/mcp.json");
    expect(paths).toContain(".cursor/rules/krds-a11y.mdc");
    expect(paths).toContain(".gemini/settings.json");

    expect(json(join(cwd, ".cursor", "mcp.json"))).toHaveProperty("mcpServers.krds-a11y");
    expect(readFileSync(join(cwd, ".cursor", "rules", "krds-a11y.mdc"), "utf8")).toContain("krds://guides/jsp");
    const gemini = json(join(cwd, ".gemini", "settings.json")) as { theme: string; mcpServers: Record<string, unknown> };
    expect(gemini.theme).toBe("dark");
    expect(gemini.mcpServers["krds-a11y"]).toBeDefined();

    // 재실행 시 전부 멱등
    expect(runInit(cwd).every((i) => i.action === "unchanged")).toBe(true);
  });

  it("agents: ['cursor', 'gemini']로 지정하면 해당 에이전트와 SKILL.md만 생성한다", () => {
    const cwd = freshDir();
    const items = runInit(cwd, { agents: ["cursor", "gemini"] });
    expect(items.map((i) => i.path)).toEqual([
      ".agents/skills/krds-a11y/SKILL.md",
      ".cursor/mcp.json",
      ".cursor/rules/krds-a11y.mdc",
      ".gemini/settings.json",
    ]);
  });
});
