/**
 * One action an alarm carries out, in the forms its targets take it.
 */
export interface SimCloudWatchAlarmNotification {
  /** The SNS topic or Lambda function the action names. */
  readonly actionArn: string;
  readonly alarmArn: string;

  /** The subject and message an SNS topic is published. */
  readonly subject: string;
  readonly message: string;

  /** The event a Lambda function is invoked with. */
  readonly event: object;
}

/**
 * One change of state, as CloudWatch puts it on the default event bus.
 */
export interface SimCloudWatchAlarmStateChange {
  readonly alarmArn: string;
  readonly at: Date;
  readonly detail: object;
}

/**
 * Where an alarm's actions reach.
 *
 * An alarm holds an ARN and nothing else, so what that ARN names is resolved
 * when the alarm fires rather than when it is created: a topic made after the
 * alarm is a topic the alarm can still reach, as it would be in an account.
 */
export interface SimCloudWatchAlarmTargets {
  /**
   * Carry out one action, or throw saying why it could not be.
   */
  notify(notification: SimCloudWatchAlarmNotification): Promise<void>;

  /**
   * Put a change of state on the default event bus.
   */
  publish(change: SimCloudWatchAlarmStateChange): Promise<void>;
}

/**
 * The targets a simulated CloudWatch built on its own has, which are none.
 *
 * Alarms still evaluate and change state without anything to notify. Firing at
 * nothing is reported as a failure rather than passing quietly, because an
 * alarm whose action reaches nowhere is exactly what a test setting one up is
 * checking against.
 */
export class SimCloudWatchNoAlarmTargets implements SimCloudWatchAlarmTargets {
  /**
   * Refuse every notification, since there is nothing here to notify.
   */
  notify(notification: SimCloudWatchAlarmNotification): Promise<void> {
    return Promise.reject(
      new Error(
        `${notification.actionArn} is not reachable: this simulated ` +
          `CloudWatch was built without the rest of the simulation, so it has ` +
          `no SNS or Lambda to reach.`,
      ),
    );
  }

  /**
   * Drop the event. There is no bus here, and no alarm asked for one.
   */
  publish(): Promise<void> {
    return Promise.resolve();
  }
}
