import { simStatesFailureFrom } from "../../execution/sim-states-failure.js";
import type { SimStatesTaskAnswer } from "../hold/sim-states-task-answer.js";
import type { SimStatesTaskHold } from "../hold/sim-states-task-hold.js";

/**
 * How many times a job is looked at as background work before the clock paces
 * the looking.
 *
 * A job whose work takes no simulated time ends within these, and a test
 * settles it with `backgroundTasksComplete`.
 */
const looksBeforeClock = 100;

const millisecondsInASecond = 1000;

/**
 * How much of the time a job has already taken goes by between two looks.
 *
 * A job running for simulated hours is looked at less often as it goes on, so
 * advancing the clock over it stays cheap.
 */
const elapsedPerLook = 60;

/**
 * Look at a job until it has ended, then answer the attempt waiting for it.
 *
 * `look` answers with nothing while the job is still going.
 */
export function pollSimStatesJob(
  hold: SimStatesTaskHold,
  look: () => Promise<SimStatesTaskAnswer | undefined>,
): void {
  const { background } = hold;
  const startedAt = background.now().getTime();
  let looks = 0;

  const next = (): void => {
    // The attempt can close while the job is being looked at.
    if (!hold.isOpen) {
      return;
    }

    looks += 1;

    if (looks <= looksBeforeClock) {
      background.schedule(poll);
      return;
    }

    const now = background.now().getTime();
    const wait = Math.max(
      millisecondsInASecond,
      Math.round((now - startedAt) / elapsedPerLook),
    );

    background.scheduleAt(new Date(now + wait), poll);
  };

  const poll = async (): Promise<void> => {
    if (!hold.isOpen) {
      return;
    }

    const answer = await looked(look);

    if (answer !== undefined) {
      await hold.settle(answer);
      return;
    }

    next();
  };

  hold.whenClosed(() => {
    background.cancelScheduled(poll);
  });
  next();
}

/**
 * Look once, reading a refusal as the task failing.
 */
async function looked(
  look: () => Promise<SimStatesTaskAnswer | undefined>,
): Promise<SimStatesTaskAnswer | undefined> {
  try {
    return await look();
  } catch (error) {
    return { ...simStatesFailureFrom(error), kind: "failed" };
  }
}
