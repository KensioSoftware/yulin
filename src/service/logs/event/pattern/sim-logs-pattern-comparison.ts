import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import type {
  SimLogsPatternReader,
  SimLogsPatternTest,
} from "./sim-logs-pattern-reader.js";
import { simLogsPatternRegex } from "./sim-logs-pattern-regex.js";
import type { SimLogsPatternToken } from "./sim-logs-pattern-token.js";

/**
 * One value a pattern compares, as text and as a number where it is one.
 */
export interface SimLogsPatternValue {
  readonly text: string;
  readonly number: number | undefined;
}

type Comparison = SimLogsPatternTest<SimLogsPatternValue>;

/**
 * The operators that put two numbers in order.
 */
const orderings = new Map<string, (left: number, right: number) => boolean>([
  [">", (left, right): boolean => left > right],
  ["<", (left, right): boolean => left < right],
  [">=", (left, right): boolean => left >= right],
  ["<=", (left, right): boolean => left <= right],
]);

/**
 * Read an operator and the string, number or regular expression after it.
 *
 * `checkBare` refuses the text a syntax wants quotation marks around.
 */
export function readSimLogsPatternComparison(
  reader: SimLogsPatternReader,
  checkBare?: (text: string) => void,
): Comparison {
  const operator = reader.take("an operator", "operator").text;
  const operand = reader.take("a value", "quoted", "regex", "word");

  if (operand.kind === "word") {
    checkBare?.(operand.text);
  }

  const ordering = orderings.get(operator);

  if (ordering !== undefined) {
    const limit = operandNumber(operand);

    if (limit === undefined) {
      throw simLogsInvalidFilterPattern(
        `${operator} compares numbers, and ${operand.text} is not one`,
      );
    }

    return ({ number }) => number !== undefined && ordering(number, limit);
  }

  const equals = equality(operand);

  if (operator === "!=") {
    return (value) => !equals(value);
  }

  return equals;
}

/**
 * What a value has to be to equal an operand.
 */
function equality(operand: SimLogsPatternToken): Comparison {
  if (operand.kind === "regex") {
    const regex = simLogsPatternRegex(operand.text);

    return ({ text }) => regex.test(text);
  }

  const wildcard = wildcardText(operand);
  const operandValue = operandNumber(operand);

  return ({ text, number }) =>
    wildcard.test(text) ||
    (operandValue !== undefined && number === operandValue);
}

/**
 * The number a bare operand is, where it is one.
 */
function operandNumber(operand: SimLogsPatternToken): number | undefined {
  if (operand.kind !== "word") {
    return undefined;
  }

  return simLogsPatternNumber(operand.text);
}

/**
 * Read text as a number, where the whole of it is one.
 */
export function simLogsPatternNumber(text: string): number | undefined {
  // oxlint-disable-next-line security/detect-unsafe-regex -- no digit can be matched by two of its parts.
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return undefined;
  }

  return Number(text);
}

/**
 * Text to match in full, where `*` stands for any run of characters.
 */
function wildcardText(operand: SimLogsPatternToken): RegExp {
  const literal = unescaped(operand)
    .split("*")
    .map((part) => RegExp.escape(part))
    .join(String.raw`[\s\S]*`);

  // oxlint-disable-next-line security/detect-non-literal-regexp
  return new RegExp(`^${literal}$`);
}

/**
 * The text of an operand, with the escapes of a quoted one resolved.
 */
function unescaped(operand: SimLogsPatternToken): string {
  if (operand.kind !== "quoted") {
    return operand.text;
  }

  return operand.text.replaceAll(/\\(.)/g, "$1");
}
