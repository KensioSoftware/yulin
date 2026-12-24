const millisecondsPerHour = 60 * 60 * 1000;
const hoursPerDay = 24;
const millisecondsPerDay = hoursPerDay * millisecondsPerHour;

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
   * The longest a window can be, in hours. A window ends by the time the next
   * one opens. The windows of a cron expression or a rate in days also end
   * within the UTC day they open in.
   */
  readonly longestWindow: number;

  /**
   * The days between rotations, for a schedule that is a rate in days.
   */
  readonly days?: number | undefined;
}

function midnightOf(instant: Date): number {
  return (
    Math.floor(instant.getTime() / millisecondsPerDay) * millisecondsPerDay
  );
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
    longestWindow: hoursPerDay,
    opensAfter: (instant) =>
      new Date(midnightOf(instant) + days * millisecondsPerDay),
  };
}

/**
 * A schedule counted in hours, from midnight UTC on the day it is first asked
 * about. That is the day the secret is put on it.
 */
export function simSecretsManagerHourlySchedule(
  hours: number,
): SimSecretsManagerRotationSchedule {
  const interval = hours * millisecondsPerHour;
  let midnight: number | undefined;

  return {
    isHourly: true,
    longestWindow: Math.min(hours, hoursPerDay),
    opensAfter: (instant): Date => {
      midnight ??= midnightOf(instant);
      const opened = Math.floor((instant.getTime() - midnight) / interval);

      return new Date(midnight + (opened + 1) * interval);
    },
  };
}
