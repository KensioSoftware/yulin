import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { eventBusArnPrefix } from "../../../eventbridge/bus/sim-event-bus-arn.js";
import type {
  SimCloudWatchAlarmTransition,
  SimCloudWatchAnyAlarm,
} from "../sim-cloudwatch-alarm.js";
import { simCloudWatchActionsFieldFor } from "../sim-cloudwatch-alarm-state.js";
import { SimCloudWatchAlarmActionFailures } from "./sim-cloudwatch-alarm-action-failures.js";
import {
  simCloudWatchAlarmData,
  simCloudWatchAlarmLambdaEvent,
} from "./sim-cloudwatch-alarm-event.js";
import {
  simCloudWatchAlarmMessage,
  simCloudWatchAlarmSubject,
} from "./sim-cloudwatch-alarm-notification.js";
import type { SimCloudWatchAlarmTargets } from "./sim-cloudwatch-alarm-targets.js";

interface SimCloudWatchAlarmActionsProperties {
  readonly targets: SimCloudWatchAlarmTargets;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Tells the rest of the simulation that an alarm changed state.
 *
 * Only a change fires anything. An alarm that evaluates ten periods and stays
 * in ALARM throughout notifies once, at the transition, which is what real
 * CloudWatch does and what stops a test's queue filling with duplicates.
 */
export class SimCloudWatchAlarmActions {
  readonly failures = new SimCloudWatchAlarmActionFailures();

  readonly #targets: SimCloudWatchAlarmTargets;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimCloudWatchAlarmActionsProperties) {
    this.#targets = properties.targets;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Put the change on the default event bus, and carry out the actions the
   * alarm's new state names.
   *
   * The event is sent whether or not the alarm's actions are enabled.
   */
  async announce(
    alarm: SimCloudWatchAnyAlarm,
    transition: SimCloudWatchAlarmTransition,
  ): Promise<void> {
    await this.#publish(alarm, transition);

    if (alarm.definition.actionsEnabled) {
      await this.#fire(alarm, transition);
    }
  }

  /**
   * Put the change on the default event bus.
   *
   * A bus that refuses it is recorded like a failed action, and the alarm's
   * actions still run.
   */
  async #publish(
    alarm: SimCloudWatchAnyAlarm,
    transition: SimCloudWatchAlarmTransition,
  ): Promise<void> {
    await this.#attempt(
      alarm,
      `${eventBusArnPrefix(this.#accountRegionScope)}default`,
      async () => {
        await this.#targets.publish({
          alarmArn: alarm.arn,
          at: transition.at,
          detail: simCloudWatchAlarmData(alarm, transition),
        });
      },
    );
  }

  /**
   * Notify everything the alarm's new state names.
   *
   * A failing action never stops the others, and never stops the alarm: the
   * state has already changed by the time this runs, and real CloudWatch does
   * not roll one back because a topic was missing.
   */
  async #fire(
    alarm: SimCloudWatchAnyAlarm,
    transition: SimCloudWatchAlarmTransition,
  ): Promise<void> {
    const accountRegionScope = this.#accountRegionScope;
    const actions =
      alarm.definition[simCloudWatchActionsFieldFor(transition.state)];
    const notification = {
      alarmArn: alarm.arn,
      subject: simCloudWatchAlarmSubject({
        alarm,
        transition,
        accountRegionScope,
      }),
      message: simCloudWatchAlarmMessage({
        alarm,
        transition,
        accountRegionScope,
      }),
      event: simCloudWatchAlarmLambdaEvent(
        alarm,
        transition,
        accountRegionScope,
      ),
    };

    await Promise.all(
      actions.map(async (actionArn) => {
        await this.#attempt(alarm, actionArn, async () => {
          await this.#targets.notify({ ...notification, actionArn });
        });
      }),
    );
  }

  async #attempt(
    alarm: SimCloudWatchAnyAlarm,
    actionArn: string,
    send: () => Promise<void>,
  ): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.failures.record({
        alarmName: alarm.name,
        alarmArn: alarm.arn,
        actionArn,
        error,
      });
    }
  }
}
