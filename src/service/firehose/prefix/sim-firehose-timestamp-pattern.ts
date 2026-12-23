import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseUnsimulatedFeature,
} from "../error/sim-firehose.error.js";
import { simFirehoseTimestampFields } from "./sim-firehose-timestamp-fields.js";

/**
 * One run of a Java `DateTimeFormatter` pattern: a quoted literal, a run of
 * one letter, or anything else, which is written as it stands.
 */
const patternRuns =
  /'(?<quoted>(?:[^']|'')*)'|(?<letter>[A-Za-z])\k<letter>*|[^A-Za-z']+/gv;

/**
 * The most times Java takes each letter in a row. A letter
 * left out here takes two.
 */
const longestRuns: ReadonlyMap<string, number> = new Map([
  ["y", 19],
  ["u", 19],
  ["M", 5],
  ["L", 5],
  ["E", 5],
  ["D", 3],
  ["a", 1],
  ["S", 9],
]);

/** How many letters ask Java for the one letter form of a name. */
const narrowForm = 5;

/**
 * The Java `DateTimeFormatter` pattern a `!{timestamp:...}` expression
 * carries.
 *
 * Text in single quotes is written as it is, and two quotes together write
 * one. The letters real Firehose takes and this does not, such as a week
 * number or a zone offset, are refused when the pattern is read, since a key
 * written without them would be a key no real delivery has.
 */
export class SimFirehoseTimestampPattern {
  readonly #pattern: string;

  constructor(pattern: string) {
    this.#pattern = pattern;

    if ((pattern.match(/'/gv)?.length ?? 0) % 2 === 1) {
      throw new SimFirehoseInvalidArgumentException(
        `The timestamp pattern ${pattern} leaves a single quote open`,
      );
    }

    for (const run of pattern.matchAll(patternRuns)) {
      const letter = run.groups?.["letter"];

      if (letter !== undefined && !simFirehoseTimestampFields.has(letter)) {
        throw new SimFirehoseUnsimulatedFeature(
          `Simulated Kinesis Data Firehose does not write the letter ` +
            `${letter} of the timestamp pattern ${pattern}. It writes ` +
            `${simFirehoseTimestampFields.keys().toArray().join(", ")}.`,
        );
      }

      if (letter !== undefined) {
        assertRunLength(pattern, letter, run[0].length);
      }
    }
  }

  /**
   * Write a wall-clock reading, held in the UTC fields of a date.
   */
  format(at: Date): string {
    return this.#pattern.replaceAll(patternRuns, (run: string) => {
      if (run.startsWith("'")) {
        return run === "''" ? "'" : run.slice(1, -1).replaceAll("''", "'");
      }

      return (
        simFirehoseTimestampFields.get(run.charAt(0))?.(at, run.length) ?? run
      );
    });
  }
}

/**
 * Refuse a letter written more times than Java takes it, or enough times to
 * ask for the narrow form of a name.
 */
function assertRunLength(
  pattern: string,
  letter: string,
  length: number,
): void {
  if (length > (longestRuns.get(letter) ?? 2)) {
    throw new SimFirehoseInvalidArgumentException(
      `The timestamp pattern ${pattern} has too many of the letter ${letter}`,
    );
  }

  if (length === narrowForm && "MLE".includes(letter)) {
    throw new SimFirehoseUnsimulatedFeature(
      `Simulated Kinesis Data Firehose does not write the narrow form of the ` +
        `letter ${letter}, in the timestamp pattern ${pattern}`,
    );
  }
}
