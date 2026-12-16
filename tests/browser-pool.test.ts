import { EventEmitter } from "node:events";
import type { Browser } from "playwright";
import { afterEach, describe, expect, it } from "vitest";
import { closeSharedBrowser, setBrowserIdleMs, withSharedBrowser } from "../src/report/browser-pool.js";
import { formatAriaSnapshotSection } from "../src/server/validate.js";

function fakeBrowser() {
  const emitter = new EventEmitter();
  let connected = true;
  let closeCalls = 0;
  const browser = {
    isConnected: () => connected,
    once: (event: string, listener: () => void) => emitter.once(event, listener),
    close: async () => {
      closeCalls += 1;
      if (!connected) return;
      connected = false;
      emitter.emit("disconnected");
    },
    /** 테스트에서 예기치 않은 크래시·연결 끊김을 흉내 낸다 */
    crash: () => {
      connected = false;
      emitter.emit("disconnected");
    },
    get closeCalls() {
      return closeCalls;
    },
  };
  return browser;
}

afterEach(async () => {
  await closeSharedBrowser();
  setBrowserIdleMs(120_000);
});

describe("공유 브라우저 풀 (browser-pool)", () => {
  it("연속 호출에서 같은 브라우저 인스턴스를 재사용한다", async () => {
    setBrowserIdleMs(60_000);
    let launches = 0;
    const seen: unknown[] = [];
    const launch = async () => {
      launches += 1;
      return fakeBrowser() as unknown as Browser;
    };

    await withSharedBrowser(launch, async (b) => {
      seen.push(b);
    });
    await withSharedBrowser(launch, async (b) => {
      seen.push(b);
    });

    expect(launches).toBe(1);
    expect(seen[0]).toBe(seen[1]);
  });

  it("동시 호출도 기동을 한 번만 공유하고 마지막 사용자가 끝난 뒤에 유휴 종료한다", async () => {
    setBrowserIdleMs(30);
    let launches = 0;
    let instance: ReturnType<typeof fakeBrowser> | undefined;
    const launch = async () => {
      launches += 1;
      await new Promise((r) => setTimeout(r, 10));
      instance = fakeBrowser();
      return instance as unknown as Browser;
    };

    await Promise.all([
      withSharedBrowser(launch, async () => {
        await new Promise((r) => setTimeout(r, 20));
      }),
      withSharedBrowser(launch, async () => {
        await new Promise((r) => setTimeout(r, 50));
      }),
    ]);

    expect(launches).toBe(1);
    expect(instance!.isConnected()).toBe(true);

    await new Promise((r) => setTimeout(r, 60));
    expect(instance!.isConnected()).toBe(false);
    expect(instance!.closeCalls).toBe(1);
  });

  it("브라우저가 예기치 않게 끊기면 다음 호출에서 새로 기동한다", async () => {
    setBrowserIdleMs(60_000);
    const created: ReturnType<typeof fakeBrowser>[] = [];
    const launch = async () => {
      const b = fakeBrowser();
      created.push(b);
      return b as unknown as Browser;
    };

    await withSharedBrowser(launch, async () => {});
    created[0]!.crash();
    await withSharedBrowser(launch, async () => {});

    expect(created).toHaveLength(2);
    expect(created[1]!.isConnected()).toBe(true);
  });
});

describe("formatAriaSnapshotSection", () => {
  it("짧은 스냅샷은 잘림 안내 없이 YAML 코드 블록으로 감싼다", () => {
    const lines = formatAriaSnapshotSection('- main:\n  - heading "로그인" [level=1]', 10);
    const out = lines.join("\n");
    expect(out).toContain("## 접근성 트리 (ARIA 스냅샷)");
    expect(out).toContain("```yaml");
    expect(out).toContain('- heading "로그인" [level=1]');
    expect(out).not.toContain("앞 10줄만");
  });

  it("maxLines를 넘으면 앞부분만 싣고 전체 위치(JSON)를 안내한다", () => {
    const big = Array.from({ length: 12 }, (_, i) => `- text: line ${i + 1}`).join("\n");
    const out = formatAriaSnapshotSection(big, 5).join("\n");
    expect(out).toContain("line 5");
    expect(out).not.toContain("line 6");
    expect(out).toContain("총 12줄 중 앞 5줄만");
    expect(out).toContain("results[0].ariaSnapshot");
  });
});
