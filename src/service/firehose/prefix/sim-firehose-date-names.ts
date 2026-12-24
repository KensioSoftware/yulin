const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/**
 * How many letters of a month or weekday name the short form keeps.
 */
const shortNameLength = 3;

/**
 * Write the month: its number in one or two letters, its short name in three
 * and its whole name in four.
 */
export function simFirehoseMonth(at: Date, letters: number): string {
  return named(months, at.getUTCMonth(), letters - shortNameLength, () =>
    String(at.getUTCMonth() + 1).padStart(letters, "0"),
  );
}

/**
 * Write the day of the week: its short name in up to three letters and its
 * whole name in four.
 */
export function simFirehoseWeekday(at: Date, letters: number): string {
  return named(
    weekdays,
    at.getUTCDay(),
    Math.max(letters - shortNameLength, 0),
  );
}

/**
 * A month or weekday by name: three letters of it, or the whole of it for one
 * letter more. Fewer letters than that write a number, where there is one.
 */
function named(
  names: readonly string[],
  index: number,
  lettersPastShort: number,
  numeric?: () => string,
): string {
  if (numeric !== undefined && lettersPastShort < 0) {
    return numeric();
  }

  const name = names.at(index) ?? "";

  return lettersPastShort === 0 ? name.slice(0, shortNameLength) : name;
}
