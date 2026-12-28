import type { SimLogsServiceWriter } from "../../../logs/write/sim-logs-service-writer.js";
import { simLambdaInvokeRequestContext } from "../invoke/sim-lambda-invoke-request-context.js";
import type { SimLambdaInvocationLog } from "./sim-lambda-invocation-log.js";
import { simLambdaInvokeErrorLine } from "./sim-lambda-invoke-error-log.js";
import { SimLambdaOutputLines } from "./sim-lambda-output-lines.js";
import {
  type SimLambdaPlatformLogInvocation,
  type SimLambdaPlatformLogReport,
  simLambdaEndLines,
  simLambdaStartLine,
} from "./sim-lambda-platform-lines.js";

export interface SimLambdaLogWriterProperties {
  readonly functionName: string;
  readonly logGroupName: string;
  readonly logStreamName: string;
  readonly logs: SimLogsServiceWriter;
}

/**
 * Records one execution environment's output into its log stream as plain
 * text.
 *
 * Output is written line by line because that is what a log event is. Real
 * CloudWatch Logs records one event per line, so a handler printing a
 * multi-line object gets several events, and a test filtering for one of those
 * lines finds it.
 */
export class SimLambdaLogWriter implements SimLambdaInvocationLog {
  readonly #properties: SimLambdaLogWriterProperties;
  readonly #lines = new SimLambdaOutputLines();

  constructor(properties: SimLambdaLogWriterProperties) {
    this.#properties = properties;
    properties.logs.openStream(
      properties.logGroupName,
      properties.logStreamName,
    );
  }

  /** Record the lines what the handler wrote completes. */
  write(chunk: string): void {
    const { functionName } = this.#properties;

    simLambdaInvokeRequestContext.tee(functionName, chunk);
    this.#record(this.#lines.completedBy(chunk));
  }

  /** Record the `START` line. */
  started(invocation: SimLambdaPlatformLogInvocation): void {
    this.write(simLambdaStartLine(invocation));
  }

  /**
   * Record an error nothing caught, as real Lambda's runtime does.
   *
   * Whatever the handler wrote without closing the line is a line of its own
   * first. A handler that printed half a line before failing would otherwise
   * have the error appended to it, where a filter for the error misses it.
   */
  failed(error: unknown): void {
    this.flush();
    this.write(simLambdaInvokeErrorLine(error));
  }

  /** Record the `END` and `REPORT` lines. */
  finished(
    invocation: SimLambdaPlatformLogInvocation,
    report: SimLambdaPlatformLogReport,
  ): void {
    this.write(simLambdaEndLines(invocation, report));
  }

  /**
   * Record anything written without a closing newline.
   *
   * Real Lambda records what the handler wrote when the invocation ends, so a
   * `process.stdout.write("no newline")` still reaches the log group rather
   * than waiting for a line that never comes.
   */
  flush(): void {
    this.#record(this.#lines.remaining());
  }

  #record(lines: string[]): void {
    const { logs, logGroupName, logStreamName } = this.#properties;

    logs.write(logGroupName, logStreamName, lines);
  }
}
