import type { JSONValue } from "../../../util/type-guard/json.js";
import { selectSimStatesReadPath } from "../data/sim-states-context-path.js";
import { SimStatesRuntimeFailure } from "../error/sim-step-functions.error.js";
import { simStatesMaximumWaitSeconds } from "../wait/sim-states-wait-fields.js";

/**
 * How long one attempt at a `Task` state waits before it gives up.
 */
export interface SimStatesTaskTimeouts {
  readonly TimeoutSeconds?: number;
  readonly TimeoutSecondsPath?: string;
  readonly HeartbeatSeconds?: number;
  readonly HeartbeatSecondsPath?: string;
}

/**
 * The timeouts of one attempt, with the paths read out of its input.
 */
export interface SimStatesTaskLimits {
  readonly timeoutSeconds: number | undefined;
  readonly heartbeatSeconds: number | undefined;
}

/**
 * What a refusal says a timeout can be.
 */
export const simStatesTimeoutRange =
  "It is a whole number of seconds from 1 to " +
  `${String(simStatesMaximumWaitSeconds)}.`;

/**
 * How long one attempt at a task may run for, and may go without a heartbeat.
 */
export function simStatesTaskLimits(
  timeouts: SimStatesTaskTimeouts,
  input: JSONValue,
  context: JSONValue,
): SimStatesTaskLimits {
  const limits = {
    timeoutSeconds:
      timeouts.TimeoutSeconds ??
      secondsAt(
        "TimeoutSecondsPath",
        timeouts.TimeoutSecondsPath,
        input,
        context,
      ),
    heartbeatSeconds:
      timeouts.HeartbeatSeconds ??
      secondsAt(
        "HeartbeatSecondsPath",
        timeouts.HeartbeatSecondsPath,
        input,
        context,
      ),
  };
  const problem = simStatesHeartbeatProblem(limits);

  if (problem !== undefined) {
    throw new SimStatesRuntimeFailure(problem);
  }

  return limits;
}

/**
 * What is wrong with a heartbeat that leaves no room for a timeout after it.
 *
 * Amazon States Language has the heartbeat be the smaller of the two.
 */
export function simStatesHeartbeatProblem(
  limits: SimStatesTaskLimits,
): string | undefined {
  const { heartbeatSeconds, timeoutSeconds } = limits;

  if (
    heartbeatSeconds === undefined ||
    timeoutSeconds === undefined ||
    heartbeatSeconds < timeoutSeconds
  ) {
    return undefined;
  }

  return (
    `The heartbeat of ${String(heartbeatSeconds)} seconds has to be smaller ` +
    `than the timeout of ${String(timeoutSeconds)}.`
  );
}

/**
 * Whether a value is a number of seconds a timeout can be.
 */
export function isSimStatesTimeout(
  seconds: JSONValue | undefined,
): seconds is number {
  return (
    typeof seconds === "number" &&
    Number.isSafeInteger(seconds) &&
    seconds >= 1 &&
    seconds <= simStatesMaximumWaitSeconds
  );
}

/**
 * The timeout a path selects out of the state's input.
 */
function secondsAt(
  field: string,
  path: string | undefined,
  input: JSONValue,
  context: JSONValue,
): number | undefined {
  if (path === undefined) {
    return undefined;
  }

  const seconds = selectSimStatesReadPath(path, input, context);

  if (!isSimStatesTimeout(seconds)) {
    throw new SimStatesRuntimeFailure(
      `${field} reads ${path}, which holds ${JSON.stringify(seconds)}. ${
        simStatesTimeoutRange
      }`,
    );
  }

  return seconds;
}
