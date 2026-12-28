import { format } from "node:util";

import type {
  SimLambdaConsoleMethod,
  SimLambdaOutputSink,
} from "../logging/sim-lambda-output-sink.js";

/**
 * Record a console call, and say whether it was recorded.
 *
 * Every method but `console.trace` formats its arguments the way `console.log`
 * does, so what is recorded is what the host console prints. `console.trace`
 * adds a stack, and a plain format of its arguments would put something in the
 * log group that the handler never printed. It is left to be recorded when the
 * host console writes it to a standard stream, unless the sink takes console
 * calls as structured records.
 */
export function recordSimLambdaConsoleCall(
  sink: SimLambdaOutputSink,
  method: SimLambdaConsoleMethod,
  arguments_: readonly unknown[],
): boolean {
  if (sink.print !== undefined) {
    sink.print(method, arguments_);

    return true;
  }

  if (method === "trace") {
    return false;
  }

  sink.write(`${format(...arguments_)}\n`);

  return true;
}
