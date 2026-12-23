import {
  simSecretsManagerCronSchedule,
  simSecretsManagerInvalidSchedule as invalid,
} from "./sim-secrets-manager-rotation-cron.js";

const millisecondsPerHour = 60 * 60 * 1000;
const millisecondsPerDay = 24 * millisecondsPerHour;
const fewestHours = 4;
const mostDays = 999;

const rateExpression = /^rate\((?<count>\d+) (?<unit>hour|day)s?\)$/u;
const cronExpression =
  /^cron\((?<minutes>\S+) (?<hours>\S+) \S+ \S+ \S+ (?<year>\S+)\)$/u;

/**
 * When a rotation schedule opens its windows.
 */
export interface SimSecretsManagerRotationSchedule {
  /**
   * The next window's opening after an instant, or undefined once the
   * schedule has run out.
   */
  opensAfter(instant: Date): Date | undefined;

  /**
   * Whether the schedule is written in hours. The windows of one that is last
   * an hour, and the windows of any other last until the end of the UTC day.
   */
  readonly isHourly: boolean;

  /**
   * The days between rotations, for a schedule that is a rate in days.
   */
  readonly days?: number | undefined;
}

function floorTo(unit: number, instant: Date): number {
  return Math.floor(instant.getTime() / unit) * unit;
}

/**
 * A schedule counted in days, whose windows open at midnight UTC.
 */
export function simSecretsManagerDailySchedule(
  days: number,
): SimSecretsManagerRotationSchedule {
  return {
    days,
    isHourly: false,
    opensAfter: (instant) =>
      new Date(
        floorTo(millisecondsPerDay, instant) + days * millisecondsPerDay,
      ),
  };
}

function hourlySchedule(hours: number): SimSecretsManagerRotationSchedule {
  return {
    isHourly: true,
    opensAfter: (instant) =>
      new Date(
        floorTo(millisecondsPerHour, instant) + hours * millisecondsPerHour,
      ),
  };
}

function rateSchedule(
  source: string,
  count: number,
  unit: string | undefined,
): SimSecretsManagerRotationSchedule {
  const hours = unit === "day" ? count * 24 : count;

  if (hours < fewestHours || hours > mostDays * 24) {
    throw invalid(
      source,
      `a rate is between ${String(fewestHours)} hours and ${String(mostDays)} days`,
    );
  }

  return unit === "day"
    ? simSecretsManagerDailySchedule(count)
    : hourlySchedule(count);
}

function cronSchedule(
  source: string,
  fields: Partial<Record<string, string>>,
): SimSecretsManagerRotationSchedule {
  if (fields["minutes"] !== "0" || fields["year"] !== "*") {
    throw invalid(
      source,
      "a rotation window opens on the hour, so the minutes field is 0, and " +
        "the year field is *",
    );
  }

  const schedule = simSecretsManagerCronSchedule(source);

  return {
    isHourly: !/^\d+$/u.test(fields["hours"] ?? ""),
    opensAfter: (instant) => schedule.nextAfter(instant),
  };
}

/**
 * Read a RotationRules ScheduleExpression.
 *
 * Secrets Manager takes a rate in hours or days and a six-field cron
 * expression, both in UTC. A window always opens on the hour, and a rate in
 * days opens its windows at midnight.
 */
export function simSecretsManagerRotationSchedule(
  source: string,
): SimSecretsManagerRotationSchedule {
  const rate = rateExpression.exec(source)?.groups;

  if (rate !== undefined) {
    return rateSchedule(source, Number(rate["count"]), rate["unit"]);
  }

  const cron = cronExpression.exec(source)?.groups;

  if (cron !== undefined) {
    return cronSchedule(source, cron);
  }

  throw invalid(
    source,
    "a rotation schedule is 'rate(<value> <hours or days>)' or a 'cron(...)' " +
      "of six fields",
  );
}
