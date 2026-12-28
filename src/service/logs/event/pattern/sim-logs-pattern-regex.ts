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

/** An escape, a character class, or the start of a quantifier like `{,3}`. */
const escapeClassOrOpenQuantifier = /\\.|\[(?:\\.|[^\]\\])*\]|\{,/g;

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
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(withLowerBounds(source));
  } catch {
    throw simLogsInvalidFilterPattern(
      `%${source}% is not a regular expression`,
    );
  }
}

/**
 * Write out the lower bound of every `{,n}`.
 *
 * CloudWatch Logs takes it as "at most n". JavaScript reads it as literal text.
 * An escaped brace and one inside a character class are left alone.
 */
function withLowerBounds(source: string): string {
  return source.replaceAll(escapeClassOrOpenQuantifier, (part) =>
    part === "{," ? "{0," : part,
  );
}
