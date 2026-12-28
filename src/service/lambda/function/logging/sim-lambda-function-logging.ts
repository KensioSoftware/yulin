import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimLogsServiceWriter } from "../../../logs/write/sim-logs-service-writer.js";
import type { SimLambdaInvocationLog } from "./sim-lambda-invocation-log.js";
import { SimLambdaOutput } from "./sim-lambda-output.js";
import type { SimLambdaExecutableCode } from "../code/sim-lambda-executable-code.js";
import { SimLambdaJsonLogWriter } from "./json/sim-lambda-json-log-writer.js";
import { simLambdaLoggedRequest } from "./json/sim-lambda-logged-request.js";
import { SimLambdaLogWriter } from "./sim-lambda-log-writer.js";
import { simLambdaLogStreamName } from "./sim-lambda-log-stream-name.js";
import type { SimLambdaLoggingConfig } from "../settings/sim-lambda-logging-config.js";

interface SimLambdaFunctionLoggingProperties {
  readonly functionName: string;

  /** The version whose output this is, which a log stream's name states. */
  readonly version: string;

  /** The log group to record to, and the format to record in. */
  readonly config: SimLambdaLoggingConfig;
  readonly clock: SimClock;

  /**
   * Where output is recorded. A function built standalone, outside a SimAws
   * instance, has no simulated CloudWatch Logs to record to.
   */
  readonly logs?: SimLogsServiceWriter | undefined;

  /**
   * Where this function's output goes besides its log group. Shared with every
   * other function of the same simulated Lambda, and read as each line is
   * written.
   */
  readonly output?: SimLambdaOutput | undefined;
}

/**
 * One function's side of writing its output to a log group.
 *
 * The group and stream names exist whether or not anything is recording, since
 * real Lambda derives both from the function and its execution environment and
 * a handler reads them from its context either way. What a missing simulated
 * CloudWatch Logs changes is only whether a stream is opened behind them.
 *
 * Both names are settled once, on the first invocation, and reused after it.
 * That is what an execution environment does: it cold starts, opens a stream,
 * and keeps writing to it. Yulin does not recycle execution environments, so a
 * function keeps one stream for as long as the function exists, and a new
 * simulation opens a new one.
 */
export class SimLambdaFunctionLogging {
  readonly logGroupName: string;

  /** Where this function's output goes besides its log group. */
  readonly output: SimLambdaOutput;

  readonly #properties: SimLambdaFunctionLoggingProperties;
  readonly #logs: SimLogsServiceWriter | undefined;
  #writer: SimLambdaInvocationLog | undefined;
  #logStreamName: string | undefined;

  constructor(properties: SimLambdaFunctionLoggingProperties) {
    this.#properties = properties;
    this.logGroupName = properties.config.logGroupName;
    this.#logs = properties.logs;
    this.output = properties.output ?? new SimLambdaOutput();
  }

  /**
   * This logging under a changed configuration, which a new execution
   * environment writes to. A configuration that has not changed keeps the
   * stream it has.
   */
  reconfigured(config: SimLambdaLoggingConfig): SimLambdaFunctionLogging {
    return config === this.#properties.config
      ? this
      : new SimLambdaFunctionLogging({ ...this.#properties, config });
  }

  /**
   * The stream this function's execution environment writes to, opening it if
   * this is the first invocation.
   *
   * The group and stream are reopened on every invocation, not just the first.
   * Opening is idempotent, and a test that deleted the log group in between
   * would otherwise get it back only if the next handler happened to write
   * something: real Lambda shows the stream for an invocation that logged
   * nothing at all.
   */
  logStreamName(): string {
    this.#logStreamName ??= this.coldStart();
    this.#logs?.openStream(this.logGroupName, this.#logStreamName);

    return this.#logStreamName;
  }

  /**
   * Have this function's code record what it writes.
   */
  recordFrom(code: SimLambdaExecutableCode): void {
    const writer = this.#writer;

    if (writer !== undefined) {
      code.recordOutputTo(writer, this.output);
    }
  }

  /**
   * Where a host-scope invocation's output goes, once its execution
   * environment has cold started, ready to bridge to the process globals it
   * prints through.
   *
   * Code with streams of its own is given the sink through recordFrom.
   * Host-scope code has none, and its invocation runs with this sink as the
   * one the process console and standard streams tee into.
   */
  outputScope(): {
    readonly output: SimLambdaInvocationLog | undefined;
    readonly outputSettings: SimLambdaOutput;
  } {
    return { output: this.#writer, outputSettings: this.output };
  }

  /**
   * Run an invocation, recording whatever it left unterminated once it is
   * over, and the error it ended in when it ended in one.
   *
   * The flush happens whether the handler returned or threw, because a handler
   * that logged and then failed is the one a test most wants to read the logs
   * of, and real Lambda records the output either way. The platform lines
   * around an invocation are written outside this, so they follow the flush.
   */
  async around<T>(requestId: string, run: () => Promise<T>): Promise<T> {
    const writer = this.#writer;

    try {
      return await simLambdaLoggedRequest.run(requestId, run);
    } catch (error) {
      simLambdaLoggedRequest.run(requestId, () => {
        writer?.failed(error);
      });
      throw error;
    } finally {
      simLambdaLoggedRequest.run(requestId, () => {
        writer?.flush();
      });
    }
  }

  private coldStart(): string {
    const { functionName, version, clock, config } = this.#properties;
    const { logGroupName } = this;
    const logStreamName = simLambdaLogStreamName(clock, {
      functionName,
      version,
      logGroupName,
    });
    const logs = this.#logs;

    if (logs !== undefined) {
      const stream = { functionName, logGroupName, logStreamName, logs };

      this.#writer =
        config.json === undefined
          ? new SimLambdaLogWriter(stream)
          : new SimLambdaJsonLogWriter({
              ...stream,
              clock,
              levels: config.json,
            });
    }

    return logStreamName;
  }
}
