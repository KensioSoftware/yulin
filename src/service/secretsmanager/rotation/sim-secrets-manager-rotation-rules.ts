import { SimSecretsManagerInvalidParameterException } from "../error/sim-secrets-manager.error.js";
import {
  simSecretsManagerDailySchedule,
  type SimSecretsManagerRotationSchedule,
} from "./sim-secrets-manager-rotation-interval.js";
import { simSecretsManagerRotationSchedule } from "./sim-secrets-manager-rotation-schedule.js";

const millisecondsPerSecond = 1000;
const millisecondsPerHour = 60 * 60 * millisecondsPerSecond;
const millisecondsPerDay = 24 * millisecondsPerHour;
const mostDays = 1000;
const mostHours = 24;
const durationPattern = /^(?<hours>\d{1,2})h$/u;

/**
 * The RotationRules a request carries, as the SDK writes them.
 */
export interface SimSecretsManagerRotationRulesInput {
  readonly AutomaticallyAfterDays?: number | undefined;
  readonly Duration?: string | undefined;
  readonly ScheduleExpression?: string | undefined;
}

/**
 * The period Secrets Manager may rotate a secret in.
 */
export interface SimSecretsManagerRotationWindow {
  readonly opens: Date;
  readonly closes: Date;
}

function scheduleFor(
  input: SimSecretsManagerRotationRulesInput,
): SimSecretsManagerRotationSchedule {
  const { AutomaticallyAfterDays: days, ScheduleExpression: source } = input;

  if ((days === undefined) === (source === undefined)) {
    throw new SimSecretsManagerInvalidParameterException(
      "RotationRules take either AutomaticallyAfterDays or " +
        "ScheduleExpression, and not both",
    );
  }

  if (source !== undefined) {
    return simSecretsManagerRotationSchedule(source);
  }

  if (
    !Number.isSafeInteger(days) ||
    Number(days) < 1 ||
    Number(days) > mostDays
  ) {
    throw new SimSecretsManagerInvalidParameterException(
      `AutomaticallyAfterDays must be a whole number between 1 and ${String(mostDays)}`,
    );
  }

  return simSecretsManagerDailySchedule(Number(days));
}

function durationHours(duration: string | undefined): number | undefined {
  if (duration === undefined) {
    return undefined;
  }

  const hours = Number(durationPattern.exec(duration)?.groups?.["hours"]);

  if (!(hours >= 1 && hours <= mostHours)) {
    throw new SimSecretsManagerInvalidParameterException(
      `Duration '${duration}' must be a number of hours from 1h to ${String(mostHours)}h`,
    );
  }

  return hours;
}

/**
 * When a secret rotates.
 */
export class SimSecretsManagerRotationRules {
  /**
   * Whether the next rotation counts from the last change to the value.
   *
   * AutomaticallyAfterDays does, so writing a new value puts the rotation
   * back. A ScheduleExpression keeps to its own times.
   */
  public readonly countsFromLastChange: boolean;

  private readonly input: SimSecretsManagerRotationRulesInput;
  private readonly schedule: SimSecretsManagerRotationSchedule;
  private readonly hours: number | undefined;

  constructor(input: SimSecretsManagerRotationRulesInput) {
    this.input = input;
    this.schedule = scheduleFor(input);
    this.hours = durationHours(input.Duration);

    if (Number(this.hours) > this.schedule.longestWindow) {
      throw new SimSecretsManagerInvalidParameterException(
        `Duration '${String(input.Duration)}' must not extend the rotation ` +
          `window into the next window or the next UTC day`,
      );
    }

    this.countsFromLastChange = input.ScheduleExpression === undefined;
  }

  /**
   * The rules as DescribeSecret reports them. A rate in days is reported as
   * AutomaticallyAfterDays too.
   */
  describe(): SimSecretsManagerRotationRulesInput {
    return {
      AutomaticallyAfterDays: this.schedule.days,
      Duration: this.input.Duration,
      ScheduleExpression: this.input.ScheduleExpression,
    };
  }

  /**
   * The next rotation window after an instant.
   */
  windowAfter(instant: Date): SimSecretsManagerRotationWindow | undefined {
    const opens = this.schedule.opensAfter(instant);

    return opens === undefined
      ? undefined
      : { opens, closes: this.closingOf(opens) };
  }

  private closingOf(opens: Date): Date {
    const hours = this.hours ?? (this.schedule.isHourly ? 1 : undefined);

    if (hours !== undefined) {
      return new Date(opens.getTime() + hours * millisecondsPerHour);
    }

    const day = Math.floor(opens.getTime() / millisecondsPerDay) + 1;

    return new Date(day * millisecondsPerDay - millisecondsPerSecond);
  }
}
