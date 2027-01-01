/**
 * An instant as CloudWatch writes one in an alarm's notifications and events,
 * such as `2019-10-02T17:04:40.989+0000`.
 */
export function simCloudWatchTimestamp(instant: Date): string {
  return instant.toISOString().replace("Z", "+0000");
}

/**
 * A number as an alarm's reason writes one, which always has a decimal point.
 */
export function simCloudWatchDecimal(value: number): string {
  return Number.isSafeInteger(value) ? value.toFixed(1) : String(value);
}

/**
 * A count and its noun, such as `1 datapoint` or `3 datapoints`.
 */
export function simCloudWatchCounted(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * An instant as an alarm's reason writes the start of a period, such as
 * `02/10/19 16:59:00`.
 */
export function simCloudWatchPeriodText(instant: Date): string {
  const [date = "", time = ""] = instant.toISOString().split("T", 2);
  const [year = "", month = "", day = ""] = date.split("-", 3);

  return `${day}/${month}/${year.slice(-2)} ${time.slice(0, 8)}`;
}

const longDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "2-digit",
  month: "long",
  year: "numeric",
});

/**
 * An instant as a composite alarm's reason writes it, such as
 * `Friday 22 July, 2022 15:57:45 UTC`.
 */
export function simCloudWatchLongTimestamp(instant: Date): string {
  const parts = new Map(
    longDate.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  const part = (name: Intl.DateTimeFormatPartTypes): string =>
    parts.get(name) ?? "";
  const time = instant.toISOString().slice(11, 19);

  return (
    `${part("weekday")} ${part("day")} ${part("month")}, ` +
    `${part("year")} ${time} UTC`
  );
}
