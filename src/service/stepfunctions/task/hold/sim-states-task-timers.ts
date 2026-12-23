import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimStatesTaskLimits } from "../../retry/sim-states-task-timeouts.js";
import {
  simStatesHeartbeatTimeoutError,
  simStatesTimeoutError,
} from "../../retry/sim-states-timeout-error.js";
import type { SimStatesTaskAnswer } from "./sim-states-task-answer.js";
import { SimStatesTaskTimer } from "./sim-states-task-timer.js";

interface SimStatesTaskTimersProperties {
  readonly stateName: string;
  readonly background: BackgroundScheduler;
  readonly limits: SimStatesTaskLimits;

  /**
   * What a timer running out does, given the failure it ran out with.
   */
  readonly expire: (failure: SimStatesTaskAnswer) => Promise<void>;
}

/**
 * The two timers one attempt at a task runs against.
 *
 * `TimeoutSeconds` runs from the start of the attempt. `HeartbeatSeconds` runs
 * from the last heartbeat, and every heartbeat starts it again.
 */
export class SimStatesTaskTimers {
  readonly #timeout: SimStatesTaskTimer;
  readonly #heartbeat: SimStatesTaskTimer;

  constructor(properties: SimStatesTaskTimersProperties) {
    const { background, expire, limits, stateName } = properties;

    this.#timeout = new SimStatesTaskTimer({
      background,
      seconds: limits.timeoutSeconds,
      expire: async (): Promise<void> => {
        await expire({
          kind: "failed",
          error: simStatesTimeoutError,
          cause:
            `The Task state ${stateName} ran past the seconds its ` +
            `TimeoutSeconds allows (${String(limits.timeoutSeconds)}).`,
        });
      },
    });
    this.#heartbeat = new SimStatesTaskTimer({
      background,
      seconds: limits.heartbeatSeconds,
      expire: async (): Promise<void> => {
        await expire({
          kind: "failed",
          error: simStatesHeartbeatTimeoutError,
          cause:
            `The Task state ${stateName} had no heartbeat for the seconds ` +
            `its HeartbeatSeconds allows (${String(limits.heartbeatSeconds)}).`,
        });
      },
    });
  }

  start(): void {
    this.#timeout.start();
    this.#heartbeat.start();
  }

  heartbeat(): void {
    this.#heartbeat.start();
  }

  stop(): void {
    this.#timeout.stop();
    this.#heartbeat.stop();
  }
}
