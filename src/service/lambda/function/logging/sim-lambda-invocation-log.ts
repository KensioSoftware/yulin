import type { SimLambdaOutputSink } from "./sim-lambda-output-sink.js";
import type {
  SimLambdaPlatformLogInvocation,
  SimLambdaPlatformLogReport,
} from "./sim-lambda-platform-lines.js";

/**
 * The log stream one execution environment writes to, in the format the
 * function's `LoggingConfig` names.
 *
 * It records what the handler prints, and what the Lambda service writes
 * around each invocation.
 */
export interface SimLambdaInvocationLog extends SimLambdaOutputSink {
  /** Record that an invocation has started. */
  started(invocation: SimLambdaPlatformLogInvocation): void;

  /** Record an error the handler ended in. */
  failed(error: unknown): void;

  /** Record anything the handler wrote without a closing newline. */
  flush(): void;

  /** Record that an invocation has finished, and what it measured. */
  finished(
    invocation: SimLambdaPlatformLogInvocation,
    report: SimLambdaPlatformLogReport,
  ): void;
}
