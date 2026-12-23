import type { JSONValue } from "../../../util/type-guard/json.js";
import { SimStatesInvalidDefinition } from "../error/sim-step-functions.error.js";
import { simStatesMaximumWaitSeconds } from "../wait/sim-states-wait-fields.js";
import {
  type SimStatesHandlerEntry,
  readSimStatesHandlers,
} from "./sim-states-error-equals.js";
import type { SimStatesRetrier } from "./sim-states-retrier.js";

/**
 * The jitter strategies Amazon States Language defines.
 */
const jitterStrategies = new Set<unknown>([undefined, "FULL", "NONE"]);

/**
 * The longest `MaxDelaySeconds` real Step Functions takes, which is 366 days.
 */
const maximumDelaySeconds = 31_622_400;

/**
 * Read a state's `Retry`, refusing anything this cannot run.
 *
 * The retriers are read when the state machine is created, so a state that
 * runs is one whose intervals and attempt counts are already known to be good.
 * Answers with nothing where the state carries no `Retry`.
 */
export function parseSimStatesRetriers(
  named: string,
  state: Record<string, JSONValue>,
): readonly SimStatesRetrier[] | undefined {
  return readSimStatesHandlers(named, state, "Retry", "retrier")?.map((entry) =>
    readRetrier(named, entry),
  );
}

/**
 * Read one retrier's `ErrorEquals` and the four fields that shape its wait.
 */
function readRetrier(
  named: string,
  entry: SimStatesHandlerEntry,
): SimStatesRetrier {
  const { written } = entry;

  checkJitterStrategy(named, written["JitterStrategy"]);

  return {
    ErrorEquals: entry.ErrorEquals,
    ...wholeNumber(named, written, "IntervalSeconds", 1),
    ...wholeNumber(named, written, "MaxDelaySeconds", 1, maximumDelaySeconds),
    ...wholeNumber(named, written, "MaxAttempts", 0),
    ...backoffRate(named, written),
  };
}

/**
 * Check `JitterStrategy`, which leaves the wait here as it is.
 *
 * `FULL` picks a wait at random between nothing and the backoff. A retry here
 * takes the whole backoff under either strategy. That is a wait `FULL` allows,
 * and one a test can advance the clock over.
 */
function checkJitterStrategy(
  named: string,
  written: JSONValue | undefined,
): void {
  if (!jitterStrategies.has(written)) {
    throw new SimStatesInvalidDefinition(
      `A retrier in the ${named} has a JitterStrategy of ` +
        `${JSON.stringify(written)}. It is FULL or NONE.`,
    );
  }
}

/**
 * Read one of the three whole-number fields, where the retrier carries it.
 */
function wholeNumber(
  named: string,
  written: Record<string, JSONValue>,
  field: "IntervalSeconds" | "MaxDelaySeconds" | "MaxAttempts",
  least: number,
  most = simStatesMaximumWaitSeconds,
): Record<string, number> {
  // The field is one of the three named above.
  // oxlint-disable-next-line security/detect-object-injection
  const value = written[field];

  if (value === undefined) {
    return {};
  }

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < least ||
    value > most
  ) {
    throw new SimStatesInvalidDefinition(
      `A retrier in the ${named} has a ${field} of ` +
        `${JSON.stringify(value)}. It is a whole number from ` +
        `${String(least)} to ${String(most)}.`,
    );
  }

  return { [field]: value };
}

/**
 * Read `BackoffRate`, which multiplies the wait for each retry already taken.
 */
function backoffRate(
  named: string,
  written: Record<string, JSONValue>,
): Record<string, number> {
  const value = written["BackoffRate"];

  if (value === undefined) {
    return {};
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) {
    throw new SimStatesInvalidDefinition(
      `A retrier in the ${named} has a BackoffRate of ` +
        `${JSON.stringify(value)}. It is at least 1, since a wait that ` +
        "shrank would retry faster the longer a failure went on.",
    );
  }

  return { BackoffRate: value };
}
