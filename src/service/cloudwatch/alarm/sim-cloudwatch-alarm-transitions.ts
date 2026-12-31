import type { SimCloudWatchAlarmActions } from "./action/sim-cloudwatch-alarm-actions.js";
import {
  evaluateSimCloudWatchComposite,
  simCloudWatchCompositeParents,
} from "./composite/sim-cloudwatch-composite-evaluation.js";
import type {
  SimCloudWatchAlarmStanding,
  SimCloudWatchAlarmTransition,
  SimCloudWatchAnyAlarm,
  SimCloudWatchCompositeAlarm,
} from "./sim-cloudwatch-alarm.js";
import type { SimCloudWatchAlarmStore } from "./sim-cloudwatch-alarm-store.js";

interface SimCloudWatchAlarmTransitionsProperties {
  readonly alarms: SimCloudWatchAlarmStore;
  readonly actions: SimCloudWatchAlarmActions;
}

/** An alarm that changed state, and the change. */
interface Moved {
  readonly alarm: SimCloudWatchAnyAlarm;
  readonly transition: SimCloudWatchAlarmTransition;
}

/**
 * Moves alarms between states, and everything that follows from a move.
 *
 * Every composite alarm watching the one that moved is evaluated at the same
 * instant. The changes are then announced in the order they happened.
 */
export class SimCloudWatchAlarmTransitions {
  readonly #alarms: SimCloudWatchAlarmStore;
  readonly #actions: SimCloudWatchAlarmActions;

  constructor(properties: SimCloudWatchAlarmTransitionsProperties) {
    this.#alarms = properties.alarms;
    this.#actions = properties.actions;
  }

  /**
   * Move an alarm to a state. An alarm already there does nothing.
   */
  async move(
    alarm: SimCloudWatchAnyAlarm,
    standing: SimCloudWatchAlarmStanding,
  ): Promise<void> {
    for (const { alarm: moved, transition } of this.#moves(alarm, standing)) {
      // One at a time, so a subscriber sees a child before its composite.
      // oxlint-disable-next-line no-await-in-loop
      await this.#actions.announce(moved, transition);
    }
  }

  /**
   * Evaluate a composite alarm that has just been created or updated.
   */
  async evaluate(
    composite: SimCloudWatchCompositeAlarm,
    because: "created" | "updated",
    at: Date,
  ): Promise<void> {
    const standing = evaluateSimCloudWatchComposite(
      this.#alarms,
      composite,
      because,
      at,
    );

    if (standing !== undefined) {
      await this.move(composite, standing);
    }
  }

  #moves(
    alarm: SimCloudWatchAnyAlarm,
    standing: SimCloudWatchAlarmStanding,
  ): readonly Moved[] {
    const transition = alarm.moveTo(standing);

    if (transition === undefined) {
      return [];
    }

    const parents = simCloudWatchCompositeParents(this.#alarms, alarm.name);

    return [
      { alarm, transition },
      ...parents.flatMap((parent) => {
        const evaluated = evaluateSimCloudWatchComposite(
          this.#alarms,
          parent,
          alarm,
          standing.at,
        );

        return evaluated === undefined ? [] : this.#moves(parent, evaluated);
      }),
    ];
  }
}
