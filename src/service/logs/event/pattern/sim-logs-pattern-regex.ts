import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";

/**
 * The characters CloudWatch Logs accepts in a filter pattern's regular
 * expression.
 *
 * Alphanumerics, a short list of symbols, a space, and the operators. Round
 * brackets and multi-byte characters are absent, and AWS refuses both.
 */
const supportedCharacters = /^[\w :#=@/;,\-^$?[\]{}|\\*+.]+$/;

/**
 * An escape CloudWatch Logs reads, which is an escaped symbol, a character
 * class, a whitespace character or a two-digit hexadecimal character.
 */
const supportedEscape = /\\(?:[^A-Za-z0-9]|[dDsSwWtnr]|x[0-9A-Fa-f]{2})/g;

/**
 * Compile the regular expression a filter pattern carries between two `%`.
 *
 * CloudWatch Logs reads a subset of the usual syntax. An expression outside
 * the subset is refused here, because it would be refused by the real service
 * and JavaScript would happily compile it.
 */
export function simLogsPatternRegex(source: string): RegExp {
  const unreadable =
    !supportedCharacters.test(source) ||
    source.replaceAll(supportedEscape, "").includes("\\");

  if (unreadable) {
    throw simLogsInvalidFilterPattern(
      `the regular expression %${source}% uses syntax CloudWatch Logs does ` +
        `not support`,
    );
  }

  try {
    // CloudWatch Logs takes `{,n}` as "at most n", which JavaScript reads as
    // literal text.
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(source.replaceAll("{,", "{0,"));
  } catch {
    throw simLogsInvalidFilterPattern(
      `%${source}% is not a regular expression`,
    );
  }
}
