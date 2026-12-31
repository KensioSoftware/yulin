const secondMilliseconds = 1000;
const maxOffsetSeconds = 18 * 60 * 60;

/**
 * ISO_INSTANT or ISO_OFFSET_DATE_TIME, the two formats an expiration takes.
 *
 * An offset may carry seconds, as the example in the Parameter Store user
 * guide does.
 */
const timestampPattern =
  // The optional parts each start with a different character.
  // oxlint-disable-next-line security/detect-unsafe-regex
  /^(?<date>\d{4}-\d{2}-\d{2})T(?<time>\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(?:Z|(?<sign>[+\-])(?<offset>\d{2}:[0-5]\d(?::[0-5]\d)?))$/v;

/**
 * Read a policy timestamp as epoch milliseconds, or as nothing when it is in
 * neither format or names a date that is not in the calendar.
 */
export function simSsmPolicyTimestamp(value: unknown): number | undefined {
  const groups =
    typeof value === "string"
      ? timestampPattern.exec(value)?.groups
      : undefined;

  if (groups === undefined) {
    return undefined;
  }

  const { date = "", time = "", sign, offset = "00:00" } = groups;
  const local = Date.parse(`${date}T${time}Z`);
  const offsetSeconds = secondsIn(offset);

  if (!isOnDate(local, date) || offsetSeconds > maxOffsetSeconds) {
    return undefined;
  }

  const ahead = offsetSeconds * secondMilliseconds;

  return sign === "-" ? local + ahead : local - ahead;
}

/**
 * Whether an instant is on the date it was read from. `Date.parse` carries the
 * 30th of February over into March.
 */
function isOnDate(instant: number, date: string): boolean {
  return (
    !Number.isNaN(instant) && new Date(instant).toISOString().startsWith(date)
  );
}

function secondsIn(offset: string): number {
  const [hours = 0, minutes = 0, seconds = 0] = offset.split(":").map(Number);

  return (hours * 60 + minutes) * 60 + seconds;
}
