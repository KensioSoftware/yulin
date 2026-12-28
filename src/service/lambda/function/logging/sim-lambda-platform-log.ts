import { simLambdaReportStatus } from "../invoke/sim-lambda-timed-out.error.js";
import type { SimLambdaFunctionLogging } from "./sim-lambda-function-logging.js";
import type { SimLambdaInvocationLog } from "./sim-lambda-invocation-log.js";
import type {
  SimLambdaPlatformLogInvocation,
  SimLambdaReportStatus,
} from "./sim-lambda-platform-lines.js";

/**
 * The log streams that have had an invocation written to them, so the next
 * one is not a cold start.
 */
const startedLogs = new WeakSet<SimLambdaInvocationLog>();

/**
 * Run an invocation between the lines the Lambda service writes around it,
 * measuring the duration on the simulation's clock.
 *
 * The handler's own output is recorded inside those lines, so whatever it
 * left unterminated and any error it ended in come before its report.
 *
 * The first invocation written to a stream is the execution environment's
 * cold start, and its report is the one that carries an init duration.
 * A function with nowhere to record its output writes none of these lines.
 */
export async function simLambdaPlatformLogged<T>(
  logging: SimLambdaFunctionLogging,
  invocation: SimLambdaPlatformLogInvocation,
  run: () => Promise<T>,
): Promise<T> {
  const { clock } = invocation;
  const log = logging.outputScope().output;
  const startedAt = clock.now().getTime();
  const coldStart = log !== undefined && !startedLogs.has(log);

  if (log !== undefined) {
    startedLogs.add(log);
  }

  log?.started(invocation);

  let status: SimLambdaReportStatus = "success";

  try {
    return await logging.around(invocation.requestId, run);
  } catch (error) {
    status = simLambdaReportStatus(error);
    throw error;
  } finally {
    log?.finished(invocation, {
      durationMs: clock.now().getTime() - startedAt,
      coldStart,
      status,
    });
  }
}
