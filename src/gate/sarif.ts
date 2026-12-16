// SARIF 2.1.0 출력기 — GitHub Code Scanning / PR 인라인 주석·CI 품질 게이트 연동용.
// reports/<화면>/validate-*.json의 최신 결과를 표준 SARIF 로그로 변환한다.
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import pkg from "../../package.json";
import { listRuns, readRunTarget } from "../runs/index.js";
import type { GateResult, ScreenVerdict } from "./judge.js";

const SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json";

type SarifLevel = "error" | "warning" | "note";

export type SarifRule = {
  id: string;
  name: string;
  shortDescription: { text: string };
  properties?: { tags?: string[] };
};

export type SarifResult = {
  ruleId: string;
  level: SarifLevel;
  message: { text: string };
  locations: [
    {
      physicalLocation: {
        artifactLocation: { uri: string };
      };
    },
  ];
  properties?: Record<string, unknown>;
};

export type SarifLog = {
  $schema: string;
  version: "2.1.0";
  runs: [
    {
      tool: {
        driver: {
          name: string;
          version: string;
          informationUri: string;
          rules: SarifRule[];
        };
      };
      results: SarifResult[];
    },
  ];
};

type RawReportItem = {
  kwcagId?: string;
  name?: string;
  grade?: string;
  evidence?: {
    ruleId?: string;
    outcome?: string;
    nodes?: { selector?: string; summary?: string }[];
  }[];
};

function toPosixUri(absPath: string, baseDir: string): string {
  const rel = relative(baseDir, absPath).replace(/\\/g, "/");
  return rel && !rel.startsWith("..") ? rel : absPath.replace(/\\/g, "/");
}

function artifactUriFor(jsonPath: string, slug: string, stamp: string, dir: string, cwd: string): string {
  const target = readRunTarget(jsonPath);
  if (target?.kind === "file") return toPosixUri(target.label, cwd);
  if (target?.sources && target.sources.length > 0) return toPosixUri(target.sources[0]!, cwd);
  return toPosixUri(join(resolve(dir), slug, `${stamp}.md`), cwd);
}

/**
 * gate 판정 결과와 reports/ 원시 JSON을 SARIF 2.1.0 로그로 변환한다.
 * - KWCAG 위반 확정, 사이트 공통부 누락, 검사 무효·낡음·불량은 level: "error"
 * - KWCAG 확인필요(needs-review)는 level: "warning"
 */
export function formatSarif(result: GateResult, dir: string, cwd: string = process.cwd()): SarifLog {
  const root = resolve(dir);
  const rules = new Map<string, SarifRule>();
  const results: SarifResult[] = [];

  const ensureRule = (id: string, name: string, shortText: string) => {
    if (!rules.has(id)) {
      rules.set(id, {
        id,
        name,
        shortDescription: { text: shortText },
        properties: { tags: ["accessibility", "kwcag-2.2", "krds"] },
      });
    }
  };

  const pushResult = (
    ruleId: string,
    level: SarifLevel,
    message: string,
    uri: string,
    properties?: Record<string, unknown>,
  ) => {
    results.push({
      ruleId,
      level,
      message: { text: message },
      locations: [{ physicalLocation: { artifactLocation: { uri } } }],
      ...(properties ? { properties } : {}),
    });
  };

  if (result.screens.length === 0 && result.exitCode !== 0) {
    ensureRule("krds:gate-no-reports", "NoValidationReports", "접근성 검사 기록 없음");
    pushResult("krds:gate-no-reports", "error", result.reason, toPosixUri(root, cwd));
  }

  for (const s of result.screens) {
    const runs = listRuns(join(root, s.slug));
    const latestPath = runs[runs.length - 1];
    const uri = latestPath
      ? artifactUriFor(latestPath, s.slug, s.stamp, dir, cwd)
      : toPosixUri(join(root, s.slug), cwd);

    addGateStatusResults(s, uri, ensureRule, pushResult);
    if (!latestPath || s.broken) continue;

    let items: RawReportItem[] = [];
    try {
      const parsed = JSON.parse(readFileSync(latestPath, "utf8")) as { report?: { items?: RawReportItem[] } };
      items = Array.isArray(parsed?.report?.items) ? parsed.report.items : [];
    } catch {
      continue;
    }

    for (const item of items) {
      if (item.grade !== "violation" && item.grade !== "needs-review") continue;
      const kwcagId = item.kwcagId ?? "kwcag:unknown";
      const name = item.name ?? kwcagId;
      const level: SarifLevel = item.grade === "violation" ? "error" : "warning";
      ensureRule(kwcagId, name, `${kwcagId} ${name}`);

      const matchingEvidence = (item.evidence ?? []).filter((e) =>
        item.grade === "violation" ? e.outcome === "violation" : e.outcome === "incomplete",
      );
      if (matchingEvidence.length === 0) {
        pushResult(kwcagId, level, `[${s.slug}] ${kwcagId} ${name}`, uri, { screen: s.slug });
        continue;
      }
      for (const ev of matchingEvidence) {
        const nodes = ev.nodes ?? [];
        if (nodes.length === 0) {
          pushResult(
            kwcagId,
            level,
            `[${s.slug}] ${kwcagId} ${name} (${ev.ruleId ?? "rule"})`,
            uri,
            { screen: s.slug, ...(ev.ruleId ? { engineRuleId: ev.ruleId } : {}) },
          );
          continue;
        }
        for (const node of nodes) {
          const detail = [
            `[${s.slug}] ${kwcagId} ${name}`,
            ev.ruleId ? `(${ev.ruleId})` : "",
            node.selector ? `— ${node.selector}` : "",
            node.summary ? `: ${node.summary.replace(/\s+/g, " ").trim()}` : "",
          ]
            .filter(Boolean)
            .join(" ");
          pushResult(kwcagId, level, detail, uri, {
            screen: s.slug,
            ...(ev.ruleId ? { engineRuleId: ev.ruleId } : {}),
            ...(node.selector ? { selector: node.selector } : {}),
          });
        }
      }
    }
  }

  return {
    $schema: SARIF_SCHEMA,
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: pkg.name,
            version: pkg.version,
            informationUri: pkg.homepage,
            rules: [...rules.values()],
          },
        },
        results,
      },
    ],
  };
}

function addGateStatusResults(
  s: ScreenVerdict,
  uri: string,
  ensureRule: (id: string, name: string, shortText: string) => void,
  pushResult: (
    ruleId: string,
    level: SarifLevel,
    message: string,
    uri: string,
    properties?: Record<string, unknown>,
  ) => void,
): void {
  if (s.chromeMissing) {
    ensureRule("krds:chrome-missing", "SiteChromeMissing", "KRDS 사이트 공통부(헤더·푸터) 누락");
    pushResult(
      "krds:chrome-missing",
      "error",
      `[${s.slug}] 사이트 공통부(헤더·푸터) 누락 — withSiteChrome: true로 조립하거나 의도적 생략이면 data-krds-a11y="no-chrome"을 지정하라`,
      uri,
      { screen: s.slug },
    );
  }
  if (s.invalid) {
    ensureRule("krds:gate-invalid", "ValidationInvalid", "접근성 검사 무효");
    pushResult("krds:gate-invalid", "error", `[${s.slug}] 검사 무효: ${s.invalid}`, uri, { screen: s.slug });
  }
  if (s.broken) {
    ensureRule("krds:gate-broken", "ReportCorrupted", "검사 기록 JSON 파싱 실패");
    pushResult("krds:gate-broken", "error", `[${s.slug}] 검사 기록 불량(JSON 파싱 실패) — validate_page로 재검사하라`, uri, {
      screen: s.slug,
    });
  }
  if (s.staleness === "stale") {
    ensureRule("krds:gate-stale", "ValidationStale", "검사 후 소스 수정으로 검사 기록이 낡음");
    pushResult("krds:gate-stale", "error", `[${s.slug}] 검사 후 파일이 수정됨 — validate_page로 재검사하라`, uri, {
      screen: s.slug,
    });
  }
  if (s.staleness === "missing") {
    ensureRule("krds:gate-missing", "TargetFileMissing", "검사 대상 파일이 존재하지 않음");
    pushResult(
      "krds:gate-missing",
      "error",
      `[${s.slug}] 검사한 파일이 없어짐 — 화면을 지웠으면 reports/${s.slug} 폴더를 정리하라`,
      uri,
      { screen: s.slug },
    );
  }
}
