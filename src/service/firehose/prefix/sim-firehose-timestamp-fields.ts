import {
  simFirehoseMonth as month,
  simFirehoseWeekday as weekday,
} from "./sim-firehose-date-names.js";

const millisecondsPerDay = 86_400_000;

/**
 * Writes one field of a wall-clock reading in a given number of letters.
 */
type FieldWriter = (at: Date, letters: number) => string;

/**
 * The pattern letters a prefix can be written with.
 *
 * The date is a wall-clock reading held in the UTC fields, so every one of
 * these reads the UTC side of it whatever zone it was read in.
 */
export const simFirehoseTimestampFields: ReadonlyMap<string, FieldWriter> =
  new Map<string, FieldWriter>([
    ["y", year],
    ["u", year],
    ["M", month],
    ["L", month],
    ["d", (at, letters): string => padded(at.getUTCDate(), letters)],
    ["D", (at, letters): string => padded(dayOfYear(at), letters)],
    ["E", weekday],
    ["a", (at): string => (at.getUTCHours() < 12 ? "AM" : "PM")],
    ["H", (at, letters): string => padded(at.getUTCHours(), letters)],
    ["k", (at, letters): string => padded(at.getUTCHours() || 24, letters)],
    ["K", (at, letters): string => padded(at.getUTCHours() % 12, letters)],
    [
      "h",
      (at, letters): string => padded(at.getUTCHours() % 12 || 12, letters),
    ],
    ["m", (at, letters): string => padded(at.getUTCMinutes(), letters)],
    ["s", (at, letters): string => padded(at.getUTCSeconds(), letters)],
    [
      "S",
      (at, letters): string =>
        padded(at.getUTCMilliseconds(), 3)
          .padEnd(letters, "0")
          .slice(0, letters),
    ],
  ]);

function padded(value: number, letters: number): string {
  return String(value).padStart(letters, "0");
}

function year(at: Date, letters: number): string {
  const written = padded(at.getUTCFullYear(), letters);

  return letters === 2 ? written.slice(-2) : written;
}

function dayOfYear(at: Date): number {
  const day = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());

  return (day - Date.UTC(at.getUTCFullYear(), 0, 1)) / millisecondsPerDay + 1;
}
