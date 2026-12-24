import {
  simSecretsManagerCronHours,
  simSecretsManagerCronSchedule,
  simSecretsManagerInvalidSchedule as invalid,
} from "./sim-secrets-manager-rotation-cron.js";
import {
  simSecretsManagerDailySchedule,
  simSecretsManagerHourlySchedule,
  type SimSecretsManagerRotationSchedule,
} from "./sim-secrets-manager-rotation-interval.js";

const hoursPerDay = 24;
const fewestHours = 4;
const mostDays = 999;

const rateExpression = /^rate\((?<count>\d+) (?<unit>hour|day)s?\)$/u;
const cronExpression =
  /^cron\((?<minutes>\S+) (?<hours>\S+) \S+ \S+ \S+ (?<year>\S+)\)$/u;

function rateSchedule(
  source: string,
  count: number,
  unit: string | undefined,
): SimSecretsManagerRotationSchedule {
  const hours = unit === "day" ? count * hoursPerDay : count;

  if (hours < fewestHours || hours > mostDays * hoursPerDay) {
    throw invalid(
      source,
      `a rate is between ${String(fewestHours)} hours and ${String(mostDays)} days`,
    );
  }

  return unit === "day"
    ? simSecretsManagerDailySchedule(count)
    : simSecretsManagerHourlySchedule(count);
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
  const { shortestGap, last } = simSecretsManagerCronHours(source);

  if (shortestGap < fewestHours) {
    throw invalid(
      source,
      `a secret rotates at most every ${String(fewestHours)} hours`,
    );
  }

  return {
    longestWindow: Math.min(shortestGap, hoursPerDay - last),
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
