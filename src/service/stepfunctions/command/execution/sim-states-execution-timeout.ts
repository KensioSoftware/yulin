import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimStatesExecution } from "../../execution/sim-states-execution.js";
import { simStatesTimeoutError } from "../../retry/sim-states-timeout-error.js";

const millisecondsInASecond = 1000;

/**
 * End an execution at the state machine's own `TimeoutSeconds`.
 *
 * Answers with the way to take the timeout off the clock, for an execution
 * that ended by itself first. An execution with no timeout answers with
 * nothing.
 */
export function simStatesExecutionTimeout(
  execution: SimStatesExecution,
  seconds: number | undefined,
  background: BackgroundScheduler,
): (() => void) | undefined {
  if (seconds === undefined) {
    return undefined;
  }

  const due = new Date(
    execution.startDate.getTime() + seconds * millisecondsInASecond,
  );
  const expire = async (): Promise<void> => {
    execution.cutShort({
      status: "TIMED_OUT",
      at: due,
      error: simStatesTimeoutError,
    });
    await execution.ending.tell();
  };

  background.scheduleAt(due, expire);

  return () => {
    background.cancelScheduled(expire);
  };
}
