export { judge, type GateResult, type ScreenVerdict, type Staleness } from "./judge.js";
export { formatHuman, parseGateArgs, runGateCli, USAGE, type GateCliArgs, type GateOutputFormat } from "./cli.js";
export { formatSarif, type SarifLog, type SarifResult, type SarifRule } from "./sarif.js";
export {
  parseStopHookArgs,
  runStopHook,
  runStopHookCli,
  STOP_HOOK_USAGE,
  type StopHookArgs,
} from "./stop-hook.js";
export {
  extractHookPaths,
  extractPatchPaths,
  judgeHookInput,
  judgeToolUse,
  PRETOOL_HOOK_USAGE,
  recordHookUiEdits,
  runPretoolHookCli,
  type PretoolVerdict,
} from "./pretool-hook.js";
export { clearUiDirty, isUiFile, readUiDirty, recordUiEdits, type UiDirtyState } from "./ui-tracker.js";
export { hookRoot, isInside, projectRoot } from "./project-root.js";
