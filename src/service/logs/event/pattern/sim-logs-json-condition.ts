import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import type { SimLogsJsonSelector } from "./sim-logs-json-selector.js";
import {
  readSimLogsPatternComparison,
  type SimLogsPatternValue,
} from "./sim-logs-pattern-comparison.js";
import type {
  SimLogsPatternReader,
  SimLogsPatternTest,
} from "./sim-logs-pattern-reader.js";

/**
 * The characters a string may hold without quotation marks around it.
 */
const bareString = /^[\w.*+-]+$/;

/**
 * The values `IS` compares with.
 */
const isValues = new Map<string, unknown>([
  ["NULL", null],
  ["TRUE", true],
  ["FALSE", false],
]);

/**
 * Read what a JSON pattern asks of a property, after its selector.
 *
 * It is `NOT EXISTS`, `IS` and a value, or a comparison.
 */
export function readSimLogsJsonCondition(
  selector: SimLogsJsonSelector,
  reader: SimLogsPatternReader,
): SimLogsPatternTest<object> {
  if (reader.accept("word", "NOT")) {
    if (!reader.accept("word", "EXISTS")) {
      throw simLogsInvalidFilterPattern("NOT has to be followed by EXISTS");
    }

    return (document) => selector.values(document).length === 0;
  }

  if (reader.accept("word", "IS")) {
    return isCondition(selector, reader);
  }

  return comparisonCondition(selector, reader);
}

/**
 * Read what follows `IS`.
 */
function isCondition(
  selector: SimLogsJsonSelector,
  reader: SimLogsPatternReader,
): SimLogsPatternTest<object> {
  const { text } = reader.take("NULL, TRUE or FALSE", "word");

  if (!isValues.has(text)) {
    throw simLogsInvalidFilterPattern(
      `IS takes NULL, TRUE or FALSE, and was given ${text}`,
    );
  }

  const expected = isValues.get(text);

  return (document) => selector.values(document).includes(expected);
}

/**
 * Read a comparison with a string, a number or a regular expression.
 */
function comparisonCondition(
  selector: SimLogsJsonSelector,
  reader: SimLogsPatternReader,
): SimLogsPatternTest<object> {
  const compare = readSimLogsPatternComparison(reader, (bare) => {
    if (!bareString.test(bare)) {
      throw simLogsInvalidFilterPattern(
        `${bare} has to be in double quotation marks`,
      );
    }
  });

  return (document) =>
    selector
      .values(document)
      .map((value) => comparable(value))
      .some((value) => value !== undefined && compare(value));
}

/**
 * The value a comparison reads, where a JSON value is a string or a number.
 *
 * Nothing else compares. An array or object never matches, and a boolean or
 * null is matched with `IS`.
 */
function comparable(value: unknown): SimLogsPatternValue | undefined {
  if (typeof value === "string") {
    return { text: value, number: undefined };
  }

  if (typeof value === "number") {
    return { text: String(value), number: value };
  }

  return undefined;
}
