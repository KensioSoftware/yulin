import type { SimClock } from "../../../../util/clock/sim-clock.js";

/**
 * What the platform lines of one invocation need to say.
 */
export interface SimLambdaPlatformLogInvocation {
  readonly requestId: string;

  /** The version the invocation ran, which is `$LATEST` or a number. */
  readonly version: string;
  readonly memorySizeMb: number;

  /** The clock the invocation's duration is measured on. */
  readonly clock: SimClock;
}

/** The endings a report tells apart. */
export type SimLambdaReportStatus = "error" | "success" | "timeout";

/**
 * What an invocation's `REPORT` line measures.
 */
export interface SimLambdaPlatformLogReport {
  readonly durationMs: number;

  /** Whether this invocation cold started its execution environment. */
  readonly coldStart: boolean;

  /** How the invocation ended. */
  readonly status: SimLambdaReportStatus;
}

/**
 * The memory a `REPORT` line says the invocation used, short of a function
 * given less.
 */
const nominalMemoryUsedMb = 64;

/**
 * What an invocation measured, as its report states it.
 *
 * Duration is measured on the simulation's clock, so it is the simulated time
 * the handler waited through. Billed duration rounds it up to the next
 * millisecond, as AWS bills. The memory used is a nominal figure and is not
 * measured, since the handler shares a process with everything else in the
 * test run.
 */
export function simLambdaReportMetrics(
  invocation: SimLambdaPlatformLogInvocation,
  report: SimLambdaPlatformLogReport,
): {
  readonly durationMs: number;
  readonly billedDurationMs: number;
  readonly maxMemoryUsedMb: number;
} {
  const durationMs = Math.max(report.durationMs, 0);

  return {
    durationMs,
    billedDurationMs: Math.max(Math.ceil(durationMs), 1),
    maxMemoryUsedMb: Math.min(nominalMemoryUsedMb, invocation.memorySizeMb),
  };
}

/**
 * The `START` line real Lambda writes before a handler runs.
 */
export function simLambdaStartLine(
  invocation: SimLambdaPlatformLogInvocation,
): string {
  return `START RequestId: ${invocation.requestId} Version: ${invocation.version}\n`;
}

/**
 * The `END` and `REPORT` lines real Lambda writes once a handler is done,
 * whether it returned or threw.
 *
 * A cold start reports an init duration of zero, since a cold start here costs
 * no time. A timeout is the one ending the text `REPORT` line names.
 */
export function simLambdaEndLines(
  invocation: SimLambdaPlatformLogInvocation,
  report: SimLambdaPlatformLogReport,
): string {
  const { requestId, memorySizeMb } = invocation;
  const measured = simLambdaReportMetrics(invocation, report);
  const fields = [
    `RequestId: ${requestId}`,
    `Duration: ${measured.durationMs.toFixed(2)} ms`,
    `Billed Duration: ${String(measured.billedDurationMs)} ms`,
    `Memory Size: ${String(memorySizeMb)} MB`,
    `Max Memory Used: ${String(measured.maxMemoryUsedMb)} MB`,
    ...(report.coldStart ? ["Init Duration: 0.00 ms"] : []),
    ...(report.status === "timeout" ? ["Status: timeout"] : []),
  ];

  return `END RequestId: ${requestId}\nREPORT ${fields.join("\t")}\t\n`;
}
