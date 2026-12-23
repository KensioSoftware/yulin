import type {
  SimStatesFailOutcome,
  SimStatesRetryOutcome,
} from "../execution/sim-states-state-outcome.js";
import {
  type SimStatesAttemptState,
  simStatesRetriesTaken,
  simStatesRetryTaken,
} from "./sim-states-attempt-state.js";
import { simStatesErrorMatches } from "./sim-states-error-name.js";
import {
  type SimStatesRetrier,
  simStatesRetriesAllowed,
  simStatesRetryDelaySeconds,
} from "./sim-states-retrier.js";

const millisecondsInASecond = 1000;

/**
 * The next attempt a retrier asks for, where one matches and has attempts left.
 *
 * The retriers are tried in the order they were written and the first one
 * naming the error takes it. Each keeps its own count, the way Amazon States
 * Language counts them.
 */
export function simStatesRetryOutcome(
  retriers: readonly SimStatesRetrier[],
  failure: SimStatesFailOutcome,
  attempt: SimStatesAttemptState,
  now: Date,
): SimStatesRetryOutcome | undefined {
  const matched = retriers
    .map((retrier, index) => ({ retrier, index }))
    .find(({ retrier }) =>
      simStatesErrorMatches(retrier.ErrorEquals, failure.error),
    );

  if (matched === undefined) {
    return undefined;
  }

  const { retrier, index } = matched;
  const taken = simStatesRetriesTaken(attempt, index);

  if (taken >= simStatesRetriesAllowed(retrier)) {
    return undefined;
  }

  const delay = simStatesRetryDelaySeconds(retrier, taken);

  return {
    kind: "retry",
    until: new Date(now.getTime() + delay * millisecondsInASecond),
    attempt: simStatesRetryTaken(attempt, index),
  };
}
