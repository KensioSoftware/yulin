const millisecondsPerSecond = 1000;

/**
 * The functions that read a part of the date off each period, in UTC.
 */
export const simCloudWatchMathDates: ReadonlyMap<
  string,
  (instant: Date) => number
> = new Map<string, (instant: Date) => number>([
  ["MINUTE", (instant): number => instant.getUTCMinutes()],
  ["HOUR", (instant): number => instant.getUTCHours()],
  // Monday is 1 and Sunday is 7.
  ["DAY", (instant): number => ((instant.getUTCDay() + 6) % 7) + 1],
  ["DATE", (instant): number => instant.getUTCDate()],
  ["MONTH", (instant): number => instant.getUTCMonth() + 1],
  ["YEAR", (instant): number => instant.getUTCFullYear()],
  ["EPOCH", (instant): number => instant.getTime() / millisecondsPerSecond],
]);
