// 지연 싱글턴 Chromium 풀 — validate_page·inspect_page가 매 호출마다 브라우저를 새로 띄우는 비용을 줄인다.
// 각 호출은 독립된 BrowserContext를 쓰고 끝나면 닫아 쿠키·스토리지·캐시 격리를 유지한다.
// 유휴 타이머는 unref() 처리해 CLI·테스트 프로세스 종료를 붙잡지 않는다.
import type { Browser } from "playwright";

const DEFAULT_IDLE_MS = 120_000;

let sharedPromise: Promise<Browser> | undefined;
let activeUsers = 0;
let idleTimer: ReturnType<typeof setTimeout> | undefined;
let idleMs = readEnvIdleMs();

function readEnvIdleMs(): number {
  const raw = process.env.KRDS_A11Y_BROWSER_IDLE_MS;
  if (!raw) return DEFAULT_IDLE_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_IDLE_MS;
}

function clearIdleTimer(): void {
  if (idleTimer !== undefined) {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  }
}

function scheduleIdleClose(): void {
  clearIdleTimer();
  if (activeUsers > 0 || !sharedPromise) return;
  if (idleMs === 0) {
    void closeSharedBrowser();
    return;
  }
  idleTimer = setTimeout(() => {
    idleTimer = undefined;
    if (activeUsers === 0) void closeSharedBrowser();
  }, idleMs);
  // 타이머 때문에 Node 프로세스(테스트·단발 CLI)가 종료되지 않는 일을 막는다
  idleTimer.unref();
}

async function acquireBrowser(launch: () => Promise<Browser>): Promise<Browser> {
  clearIdleTimer();
  if (sharedPromise) {
    try {
      const existing = await sharedPromise;
      if (existing.isConnected()) return existing;
    } catch {
      // 직전 기동 실패 — 새로 시도한다
    }
    sharedPromise = undefined;
  }
  const launching = launch().then((browser) => {
    browser.once("disconnected", () => {
      if (sharedPromise === launching) {
        sharedPromise = undefined;
        clearIdleTimer();
      }
    });
    return browser;
  });
  sharedPromise = launching;
  try {
    return await launching;
  } catch (error) {
    if (sharedPromise === launching) sharedPromise = undefined;
    throw error;
  }
}

/**
 * 공유 Chromium 인스턴스를 빌려 작업을 실행한다.
 * 사용 중에는 유휴 종료를 멈추고, 모든 사용자가 끝나면 유휴 시간 뒤 자동으로 닫는다.
 */
export async function withSharedBrowser<T>(
  launch: () => Promise<Browser>,
  fn: (browser: Browser) => Promise<T>,
): Promise<T> {
  activeUsers += 1;
  clearIdleTimer();
  try {
    const browser = await acquireBrowser(launch);
    return await fn(browser);
  } finally {
    activeUsers = Math.max(0, activeUsers - 1);
    if (activeUsers === 0) scheduleIdleClose();
  }
}

/** 공유 브라우저를 즉시 닫는다 — MCP 서버 종료 시점이나 테스트 정리용 */
export async function closeSharedBrowser(): Promise<void> {
  clearIdleTimer();
  const current = sharedPromise;
  sharedPromise = undefined;
  if (!current) return;
  try {
    const browser = await current;
    if (browser.isConnected()) await browser.close();
  } catch {
    /* 이미 종료됐거나 기동 실패 */
  }
}

/** 테스트·설정용 유휴 타임아웃 조정 (ms, 0이면 사용 직후 즉시 종료) */
export function setBrowserIdleMs(ms: number): void {
  idleMs = Math.max(0, ms);
}
