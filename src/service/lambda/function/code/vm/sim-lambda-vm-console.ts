import { Console } from "node:console";

import type { SimLambdaOutput } from "../../logging/sim-lambda-output.js";
import {
  simLambdaConsoleMethods,
  type SimLambdaOutputSink,
} from "../../logging/sim-lambda-output-sink.js";
import { SimLambdaVmOutputStream } from "./sim-lambda-vm-output-stream.js";

interface SimLambdaVmConsoleProperties {
  readonly stdout: SimLambdaVmOutputStream;
  readonly stderr: SimLambdaVmOutputStream;
  readonly sink: SimLambdaOutputSink;
  readonly output: SimLambdaOutput | undefined;
}

/**
 * The console the sandbox gives function code.
 *
 * It is built over the sandbox's standard streams, which record what is
 * written to them. A sink taking console calls as structured records is given
 * each call directly. The call then prints to the host through a second
 * console whose streams record nothing, because the call is already recorded.
 */
export function makeSimLambdaVmConsole(
  properties: SimLambdaVmConsoleProperties,
): Console {
  const { stdout, stderr, sink, output } = properties;
  const sandboxConsole = new Console({ stdout, stderr });

  if (sink.print === undefined) {
    return sandboxConsole;
  }

  const hostConsole = new Console({
    stdout: new SimLambdaVmOutputStream(() => process.stdout, output),
    stderr: new SimLambdaVmOutputStream(() => process.stderr, output),
  });

  for (const method of simLambdaConsoleMethods) {
    // oxlint-disable-next-line security/detect-object-injection -- one of the runtime's own fixed method names.
    sandboxConsole[method] = (...arguments_: readonly unknown[]): void => {
      sink.print?.(method, arguments_);
      // oxlint-disable-next-line security/detect-object-injection -- one of the runtime's own fixed method names.
      hostConsole[method](...arguments_);
    };
  }

  return sandboxConsole;
}
