import { simCloudWatchCompositeParents } from "../../alarm/composite/sim-cloudwatch-composite-evaluation.js";
import type { SimCloudWatchAnyAlarm } from "../../alarm/sim-cloudwatch-alarm.js";
import { SimCloudWatchValidationError } from "../../error/sim-cloudwatch.error.js";
import type { SimCloudWatchRequestOptions } from "../sim-cloudwatch-request-options.js";
import type {
  SimDeleteAlarmsCommand,
  SimDeleteAlarmsCommandOutput,
  SimSwitchAlarmActionsCommand,
  SimSwitchAlarmActionsCommandOutput,
} from "./alarm.command.js";
import type { SimCloudWatchAlarmContext } from "./sim-cloudwatch-alarm-context.js";
import { requiredSimCloudWatchAlarmNames } from "./sim-cloudwatch-alarm-names.js";

/**
 * The commands that act on alarms already there, by name.
 *
 * None of them says anything about a name that is not there.
 */
export class SimCloudWatchChangeAlarms {
  readonly #context: SimCloudWatchAlarmContext;

  constructor(context: SimCloudWatchAlarmContext) {
    this.#context = context;
  }

  /**
   * Remove alarms, and stop evaluating them.
   *
   * An alarm a composite alarm depends on stays, and the request is refused
   * before it removes anything.
   */
  deleteAlarms(
    command: SimDeleteAlarmsCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimDeleteAlarmsCommandOutput {
    const { alarms, schedule } = this.#context;
    const names = this.#authorizedNames(
      "cloudwatch:DeleteAlarms",
      command.input.AlarmNames,
      options,
    );

    this.#refuseUndeletable(names);

    for (const alarmName of names) {
      schedule.stop(alarmName);
      alarms.delete(alarmName);
    }

    return { $metadata: {} };
  }

  /**
   * Turn the actions of some alarms on or off.
   *
   * An alarm with its actions off still evaluates, changes state and puts its
   * state change event on the event bus.
   */
  switchActions(
    actionsEnabled: boolean,
    command: SimSwitchAlarmActionsCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimSwitchAlarmActionsCommandOutput {
    const names = this.#authorizedNames(
      actionsEnabled
        ? "cloudwatch:EnableAlarmActions"
        : "cloudwatch:DisableAlarmActions",
      command.input.AlarmNames,
      options,
    );

    for (const alarm of this.#found(names)) {
      alarm.switchActions(actionsEnabled, this.#context.clock.now());
    }

    return { $metadata: {} };
  }

  #authorizedNames(
    action: string,
    alarmNames: readonly string[] | undefined,
    options: SimCloudWatchRequestOptions | undefined,
  ): readonly string[] {
    const names = requiredSimCloudWatchAlarmNames(alarmNames);

    for (const alarmName of names) {
      this.#context.authorizer.authorizeAlarm(
        action,
        alarmName,
        options?.caller,
      );
    }

    return names;
  }

  #found(names: readonly string[]): readonly SimCloudWatchAnyAlarm[] {
    return names.flatMap((name) => this.#context.alarms.findAny(name) ?? []);
  }

  #refuseUndeletable(names: readonly string[]): void {
    const { alarms } = this.#context;
    const composites = names.filter(
      (name) => alarms.findComposite(name) !== undefined,
    );

    if (composites.length > 1) {
      throw new SimCloudWatchValidationError(
        `One request deletes at most one composite alarm, and this one names ` +
          `${composites.join(", ")}.`,
      );
    }

    for (const name of names) {
      const parents = simCloudWatchCompositeParents(alarms, name)
        .map((parent) => parent.name)
        .filter((parent) => parent === name || !names.includes(parent));

      if (parents.length > 0) {
        throw new SimCloudWatchValidationError(
          `The alarm ${name} cannot be deleted because composite alarms ` +
            `depend on it: ${parents.join(", ")}.`,
        );
      }
    }
  }
}
