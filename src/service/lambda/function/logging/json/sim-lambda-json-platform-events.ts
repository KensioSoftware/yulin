import type { SimLambdaSystemLogLevel } from "../../settings/sim-lambda-logging-config.js";
import {
  type SimLambdaPlatformLogInvocation,
  type SimLambdaPlatformLogReport,
  simLambdaReportMetrics,
} from "../sim-lambda-platform-lines.js";
import { simLambdaLogLevelPasses } from "./sim-lambda-json-log-level.js";

/** An event the Lambda service reports, and the level it reports it at. */
export interface SimLambdaPlatformEvent {
  readonly level: SimLambdaSystemLogLevel;
  readonly type: string;
  readonly record: Record<string, unknown>;
}

/** The event an invocation starts with. */
export function simLambdaStartEvent(
  invocation: SimLambdaPlatformLogInvocation,
): SimLambdaPlatformEvent {
  const { requestId, version } = invocation;

  return {
    level: "INFO",
    type: "platform.start",
    record: { requestId, version },
  };
}

/**
 * The events an invocation ends with: the runtime finishing, then the
 * invocation's report. An invocation that did not succeed raises both to
 * `WARN`.
 */
export function simLambdaEndEvents(
  invocation: SimLambdaPlatformLogInvocation,
  report: SimLambdaPlatformLogReport,
): readonly SimLambdaPlatformEvent[] {
  const { requestId, memorySizeMb } = invocation;
  const { status, coldStart } = report;
  const { durationMs, billedDurationMs, maxMemoryUsedMb } =
    simLambdaReportMetrics(invocation, report);
  const succeeded = status === "success";

  return [
    {
      level: succeeded ? "DEBUG" : "WARN",
      type: "platform.runtimeDone",
      record: { requestId, status, metrics: { durationMs } },
    },
    {
      level: succeeded ? "INFO" : "WARN",
      type: "platform.report",
      record: {
        requestId,
        status,
        metrics: {
          durationMs,
          billedDurationMs,
          memorySizeMB: memorySizeMb,
          maxMemoryUsedMB: maxMemoryUsedMb,
          ...(coldStart && { initDurationMs: 0 }),
        },
      },
    },
  ];
}

/** The lines recording the events a function's system log level lets through. */
export function simLambdaPlatformEventLines(
  events: readonly SimLambdaPlatformEvent[],
  now: Date,
  minimum: SimLambdaSystemLogLevel,
): readonly string[] {
  return events
    .filter(({ level }) => simLambdaLogLevelPasses(level, minimum))
    .map(({ type, record }) =>
      JSON.stringify({ time: now.toISOString(), type, record }),
    );
}
