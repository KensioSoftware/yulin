import {
  isSimCloudWatchCompositeAlarm,
  isSimCloudWatchMetricAlarm,
  type SimCloudWatchAlarm,
  type SimCloudWatchAnyAlarm,
  type SimCloudWatchCompositeAlarm,
} from "./sim-cloudwatch-alarm.js";

/**
 * The alarms of one simulated CloudWatch scope.
 *
 * Alarms are keyed by name, which is the whole of their identity: a name is
 * unique within one account and region, and it is what the ARN carries. A
 * metric alarm and a composite alarm share the one set of names.
 */
export class SimCloudWatchAlarmStore {
  readonly #alarms = new Map<string, SimCloudWatchAnyAlarm>();

  /**
   * Every alarm in this scope, in the order each was created.
   */
  get every(): readonly SimCloudWatchAnyAlarm[] {
    return this.#alarms.values().toArray();
  }

  /**
   * Every metric alarm in this scope, in the order each was created.
   */
  get all(): readonly SimCloudWatchAlarm[] {
    return this.every.filter((alarm) => isSimCloudWatchMetricAlarm(alarm));
  }

  /**
   * Every composite alarm in this scope, in the order each was created.
   */
  get composites(): readonly SimCloudWatchCompositeAlarm[] {
    return this.every.filter((alarm) => isSimCloudWatchCompositeAlarm(alarm));
  }

  /**
   * Find a metric alarm.
   */
  find(alarmName: string): SimCloudWatchAlarm | undefined {
    const alarm = this.#alarms.get(alarmName);

    return alarm !== undefined && isSimCloudWatchMetricAlarm(alarm)
      ? alarm
      : undefined;
  }

  /**
   * Find a composite alarm.
   */
  findComposite(alarmName: string): SimCloudWatchCompositeAlarm | undefined {
    const alarm = this.#alarms.get(alarmName);

    return alarm !== undefined && isSimCloudWatchCompositeAlarm(alarm)
      ? alarm
      : undefined;
  }

  /**
   * Find an alarm of either type.
   */
  findAny(alarmName: string): SimCloudWatchAnyAlarm | undefined {
    return this.#alarms.get(alarmName);
  }

  put(alarm: SimCloudWatchAnyAlarm): void {
    this.#alarms.set(alarm.name, alarm);
  }

  /**
   * Remove an alarm, answering with it if it was there.
   *
   * Real DeleteAlarms says nothing about a name that is not there, so the
   * caller decides what to make of it.
   */
  delete(alarmName: string): SimCloudWatchAnyAlarm | undefined {
    const alarm = this.#alarms.get(alarmName);

    this.#alarms.delete(alarmName);

    return alarm;
  }
}
