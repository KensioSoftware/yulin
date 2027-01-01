import type { SimCloudWatchAlarmActions } from "./action/sim-cloudwatch-alarm-actions.js";
import {
  evaluateSimCloudWatchComposite,
  isSimCloudWatchAlarmInCycle,
  type SimCloudWatchEvaluationCause,
  simCloudWatchCompositeDepth,
  simCloudWatchCompositeParents,
} from "./composite/sim-cloudwatch-composite-evaluation.js";
import type {
  SimCloudWatchAlarmStanding,
  SimCloudWatchAlarmTransition,
  SimCloudWatchAnyAlarm,
  SimCloudWatchCompositeAlarm,
} from "./sim-cloudwatch-alarm.js";
import type { SimCloudWatchCompositeAlarmDefinition } from "./sim-cloudwatch-alarm-definition.js";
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
   * Evaluate a composite alarm outside a change of state in its children.
   */
  async evaluate(
    composite: SimCloudWatchCompositeAlarm,
    because: SimCloudWatchEvaluationCause,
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

  /**
   * Give a composite alarm a new configuration, and evaluate it.
   *
   * The new rule can break a cycle. Every alarm the cycle had stopped is then
   * evaluated too, children first, to catch up with what it missed.
   */
  async redefine(
    composite: SimCloudWatchCompositeAlarm,
    definition: SimCloudWatchCompositeAlarmDefinition,
    at: Date,
  ): Promise<void> {
    const stopped = this.#stopped();

    composite.redefine(definition, at);
    await this.evaluate(composite, "updated", at);

    const stillStopped = this.#stopped();
    const released = stopped
      .filter((alarm) => alarm !== composite && !stillStopped.includes(alarm))
      .toSorted((left, right) => this.#depth(left) - this.#depth(right));

    for (const alarm of released) {
      // oxlint-disable-next-line no-await-in-loop
      await this.evaluate(alarm, "released from a cycle", at);
    }
  }

  /** The composite alarms a cycle keeps from being evaluated. */
  #stopped(): readonly SimCloudWatchCompositeAlarm[] {
    return this.#alarms.composites.filter(({ name }) =>
      isSimCloudWatchAlarmInCycle(this.#alarms, name),
    );
  }

  #depth(alarm: SimCloudWatchCompositeAlarm): number {
    return simCloudWatchCompositeDepth(this.#alarms, alarm.name);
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
