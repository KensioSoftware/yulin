import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import { SimLogsDelimitedPattern } from "./pattern/sim-logs-delimited-pattern.js";
import { SimLogsJsonPattern } from "./pattern/sim-logs-json-pattern.js";
import type {
  SimLogsCompiledPattern,
  SimLogsPatternMatch,
} from "./pattern/sim-logs-structured-pattern.js";
import { SimLogsTextPattern } from "./pattern/sim-logs-text-pattern.js";

/**
 * How long a filter pattern may be.
 */
const maximumPatternLength = 1024;

/**
 * Which of the three syntaxes a pattern is written in.
 */
export type SimLogsFilterPatternSyntax = "text" | "json" | "delimited";

/**
 * A CloudWatch Logs filter pattern, and what it matches.
 *
 * The character a pattern opens with decides its syntax. `{` opens a JSON
 * pattern, `[` a space-delimited one, and anything else is plain text.
 *
 * A pattern is compiled when it is built. One that cannot be read is refused
 * there, before any event is matched against it.
 */
export class SimLogsFilterPattern {
  readonly syntax: SimLogsFilterPatternSyntax;
  readonly #compiled: SimLogsCompiledPattern;

  constructor(pattern = "") {
    if (pattern.length > maximumPatternLength) {
      throw new SimLogsInvalidParameterException(
        `1 validation error detected: Value at 'filterPattern' failed to ` +
          `satisfy constraint: Member must have length less than or equal to ` +
          `${maximumPatternLength}`,
      );
    }

    const trimmed = pattern.trim();

    this.syntax = patternSyntax(trimmed);
    this.#compiled = compiledPatterns[this.syntax](trimmed);
  }

  /**
   * Whether the pattern carries a regular expression, which CloudWatch Logs
   * limits the number of on one log group.
   */
  get hasRegex(): boolean {
    return this.#compiled.regexCount > 0;
  }

  /**
   * Whether a log event message matches this pattern.
   *
   * A pattern with no terms matches everything, as an omitted or empty filter
   * pattern does on real CloudWatch Logs.
   */
  matches(message: string): boolean {
    return this.match(message) !== undefined;
  }

  /**
   * Match a log event message, and read the fields the pattern names.
   */
  match(message: string): SimLogsPatternMatch | undefined {
    return this.#compiled.match(message);
  }

  /**
   * Refuse a reference to a field, such as `$.latency` or `$bytes`, that this
   * pattern's syntax cannot read.
   */
  checkReference(reference: string): void {
    this.#compiled.checkReference(reference);
  }
}

const compiledPatterns: Readonly<
  Record<SimLogsFilterPatternSyntax, (text: string) => SimLogsCompiledPattern>
> = {
  text: (text) => new SimLogsTextPattern(text),
  json: (text) => new SimLogsJsonPattern(text),
  delimited: (text) => new SimLogsDelimitedPattern(text),
};

function patternSyntax(pattern: string): SimLogsFilterPatternSyntax {
  if (pattern.startsWith("{")) {
    return "json";
  }

  if (pattern.startsWith("[")) {
    return "delimited";
  }

  return "text";
}
