import type { SimClock } from "../../../../../util/clock/sim-clock.js";
import { simLambdaInvokeRequestContext } from "../../invoke/sim-lambda-invoke-request-context.js";
import { simLambdaThrownValue } from "../../invoke/sim-lambda-rejected-error.js";
import type { SimLambdaLoggingConfig } from "../../settings/sim-lambda-logging-config.js";
import type { SimLambdaInvocationLog } from "../sim-lambda-invocation-log.js";
import type { SimLambdaLogWriterProperties } from "../sim-lambda-log-writer.js";
import { SimLambdaOutputLines } from "../sim-lambda-output-lines.js";
import type { SimLambdaConsoleMethod } from "../sim-lambda-output-sink.js";
import type {
  SimLambdaPlatformLogInvocation,
  SimLambdaPlatformLogReport,
} from "../sim-lambda-platform-lines.js";
import {
  simLambdaConsoleLevel,
  simLambdaLogLevelPasses,
  simLambdaPassingLines,
} from "./sim-lambda-json-log-level.js";
import { simLambdaJsonLogLine } from "./sim-lambda-json-log-line.js";
import {
  simLambdaEndEvents,
  type SimLambdaPlatformEvent,
  simLambdaPlatformEventLines,
  simLambdaStartEvent,
} from "./sim-lambda-json-platform-events.js";
import { simLambdaLoggedRequest } from "./sim-lambda-logged-request.js";

interface SimLambdaJsonLogWriterProperties extends SimLambdaLogWriterProperties {
  readonly clock: SimClock;
  readonly levels: NonNullable<SimLambdaLoggingConfig["json"]>;
}

/**
 * Records one execution environment's output into its log stream as JSON
 * objects, for a function whose `LogFormat` is `JSON`.
 *
 * Each console call is one record, and each event the Lambda service reports
 * is another. Both are filtered by the function's log levels before they reach
 * the stream. A line written straight to a standard stream is recorded as it
 * was written.
 */
export class SimLambdaJsonLogWriter implements SimLambdaInvocationLog {
  readonly #properties: SimLambdaJsonLogWriterProperties;
  readonly #lines = new SimLambdaOutputLines();

  constructor(properties: SimLambdaJsonLogWriterProperties) {
    this.#properties = properties;
    properties.logs.openStream(
      properties.logGroupName,
      properties.logStreamName,
    );
  }

  /** Record a console call at the level its method has. */
  print(method: SimLambdaConsoleMethod, arguments_: readonly unknown[]): void {
    const { clock, levels } = this.#properties;
    const level = simLambdaConsoleLevel(method);

    const passes = simLambdaLogLevelPasses(level, levels.applicationLogLevel);

    this.#record(
      passes
        ? [
            simLambdaJsonLogLine({
              timestamp: clock.now(),
              level,
              requestId: simLambdaLoggedRequest.id(),
              arguments: arguments_,
            }),
          ]
        : [],
    );
  }

  /** Record the lines a write to a standard stream completes. */
  write(chunk: string): void {
    this.#recordRaw(this.#lines.completedBy(chunk));
  }

  flush(): void {
    this.#recordRaw(this.#lines.remaining());
  }

  started(invocation: SimLambdaPlatformLogInvocation): void {
    this.#recordEvents([simLambdaStartEvent(invocation)]);
  }

  /** Record an error nothing caught, as a console error naming it. */
  failed(error: unknown): void {
    this.flush();
    this.print("error", [simLambdaThrownValue(error)]);
  }

  /**
   * Record that the runtime finished, and the invocation's report. An
   * invocation that did not succeed raises both to `WARN`.
   */
  finished(
    invocation: SimLambdaPlatformLogInvocation,
    report: SimLambdaPlatformLogReport,
  ): void {
    this.#recordEvents(simLambdaEndEvents(invocation, report));
  }

  /** Record the lines written as they stand, each at a level of its own. */
  #recordRaw(lines: readonly string[]): void {
    const { applicationLogLevel } = this.#properties.levels;

    this.#record(simLambdaPassingLines(lines, applicationLogLevel));
  }

  #recordEvents(events: readonly SimLambdaPlatformEvent[]): void {
    const { clock, levels } = this.#properties;

    this.#record(
      simLambdaPlatformEventLines(events, clock.now(), levels.systemLogLevel),
    );
  }

  #record(lines: readonly string[]): void {
    const { functionName, logs, logGroupName, logStreamName } =
      this.#properties;

    simLambdaInvokeRequestContext.tee(
      functionName,
      lines.map((line) => `${line}\n`).join(""),
    );
    logs.write(logGroupName, logStreamName, lines);
  }
}
