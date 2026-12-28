import vm from "node:vm";
import { makeSimClockDate } from "../../../../../util/clock/sim-clock-date.js";
import {
  type SimClock,
  SimRealClock,
} from "../../../../../util/clock/sim-clock.js";
import type { SimLambdaEnvironment } from "../../environment/sim-lambda-environment.js";
import type { SimLambdaOutput } from "../../logging/sim-lambda-output.js";
import {
  simLambdaNoOutputSink,
  type SimLambdaOutputSink,
} from "../../logging/sim-lambda-output-sink.js";
import { makeSimLambdaOutboundFetch } from "../../outbound/sim-lambda-outbound-fetch.js";
import {
  simLambdaClearInterval,
  simLambdaClearTimeout,
} from "../../invoke/timer/sim-lambda-clear-timer.js";
import {
  simLambdaSetInterval,
  simLambdaSetTimeout,
} from "../../invoke/timer/sim-lambda-process-timers.js";
import { installSimLambdaTimerModules } from "../../invoke/timer/sim-lambda-timer-modules.js";
import type { SimLambdaOutboundHttp } from "../../outbound/sim-lambda-outbound-http.js";
import { simLambdaVmHostGlobals } from "./sim-lambda-vm-host-globals.js";
import { makeSimLambdaVmConsole } from "./sim-lambda-vm-console.js";
import { SimLambdaVmOutputStream } from "./sim-lambda-vm-output-stream.js";
import { simLambdaAwsLambdaGlobal } from "../../stream/sim-lambda-awslambda-global.js";

/**
 * What the sandbox a function's code runs in is built from.
 */
export interface SimLambdaVmContextProperties {
  readonly environment: SimLambdaEnvironment;

  /** The time the sandbox reports, the real one by default. */
  readonly clock?: SimClock | undefined;

  /** Where the sandbox's output is recorded, nowhere by default. */
  readonly sink?: SimLambdaOutputSink | undefined;

  /**
   * Whether what the sandbox prints also reaches the host standard streams.
   * A sandbox given none forwards everything, which is what a function with
   * nowhere to record its output needs.
   */
  readonly output?: SimLambdaOutput | undefined;

  /**
   * Where the sandbox's `fetch` requests to hostnames the simulation serves
   * are answered. Without one every request reaches the network, as the host
   * `fetch` would.
   */
  readonly outboundHttp?: SimLambdaOutboundHttp | undefined;
}

/**
 * Create the sandbox vm context that sim Lambda function code runs in.
 *
 * The context provides the globals a Node.js Lambda runtime offers,
 * including an AWS-like process.env holding the standard runtime variables
 * and any variables declared for the function, and the writable standard
 * streams function code writes its output to. Everything else must be part
 * of the deployed function code archive, as on real Lambda.
 *
 * Zip code needs nothing like the process.env and Date handling the
 * in-process handler path does: this sandbox already owns its globals, so
 * both the host environment and the host clock are invisible here, and
 * nothing outside the sandbox is touched to arrange that. The same goes for
 * the HTTP clients: the `fetch` in here is the sandbox's own, and it answers
 * from the simulation for the hostnames the simulation serves.
 */
export function makeSimLambdaVmContext(
  properties: SimLambdaVmContextProperties,
): vm.Context {
  const {
    environment,
    clock = new SimRealClock(),
    sink = simLambdaNoOutputSink,
    output,
    outboundHttp,
  } = properties;

  // Writable standard streams, as the real runtime provides. Code that builds
  // its own console over them, as AWS Lambda Powertools' logger does, throws
  // at module load without them.
  const stdout = new SimLambdaVmOutputStream(() => process.stdout, output);
  const stderr = new SimLambdaVmOutputStream(() => process.stderr, output);

  // What function code writes reaches the function's log group through here.
  stdout.recordTo(sink);
  stderr.recordTo(sink);

  // The sandbox's `setTimeout` answers `util.promisify` with its promise form
  // only once the timer modules are patched. Code can promisify the global
  // without importing a timer module, so the patch goes in before any code
  // in the sandbox runs.
  installSimLambdaTimerModules();

  const context = vm.createContext({
    ...simLambdaVmHostGlobals(),
    // The sandbox's console is built over those streams, as the real
    // runtime's is, so everything function code prints goes to one place
    // whether it printed through the console or wrote to the stream itself.
    console: makeSimLambdaVmConsole({ stdout, stderr, sink, output }),
    process: {
      env: environment.variables(),
      stdout,
      stderr,
    },
    // Function code asking JavaScript for the time gets the simulation's
    // time, so a frozen or advanced clock reaches the code under test.
    Date: makeSimClockDate(clock),
    // Timers wait on the simulation's clock too, so a sandboxed handler that
    // sleeps is released by a test advancing time rather than by the host.
    // They belong to whichever invocation is running in the sandbox, which is
    // why they are resolved per call rather than built into it.
    setTimeout: simLambdaSetTimeout,
    clearTimeout: simLambdaClearTimeout,
    setInterval: simLambdaSetInterval,
    clearInterval: simLambdaClearInterval,
    // The Fetch API client, routed into the simulation. The types it works
    // with are the host's own.
    fetch: makeSimLambdaOutboundFetch(outboundHttp),
    // The runtime's own global, for response streaming.
    awslambda: simLambdaAwsLambdaGlobal,
  });

  // Node.js names its global object `global` as well as `globalThis`, and
  // bundlers emit references to it for older packages. It has to be the
  // sandbox's own global, which only exists once the context does.
  vm.runInContext("globalThis.global = globalThis;", context);

  return context;
}
