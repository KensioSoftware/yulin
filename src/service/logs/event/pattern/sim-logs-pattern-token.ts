import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";

/**
 * What one token of a structured filter pattern is.
 */
export type SimLogsPatternTokenKind =
  | "selector"
  | "quoted"
  | "regex"
  | "ellipsis"
  | "symbol"
  | "operator"
  | "word";

/**
 * One token of a structured filter pattern.
 *
 * `text` leaves out the marks around a quoted string or a regular expression.
 */
export interface SimLogsPatternToken {
  readonly kind: SimLogsPatternTokenKind;
  readonly text: string;
}

/**
 * How each kind of token is written, in the order they are tried.
 */
const tokenShapes: readonly (readonly [SimLogsPatternTokenKind, RegExp])[] = [
  // oxlint-disable-next-line security/detect-unsafe-regex -- each step opens with a character of its own, so there is one way to match.
  ["selector", /\$(?:\.[\w-]+|\.\*|\.?\['[^']+'\]|\[(?:\d+|\*)\])+/y],
  ["quoted", /"((?:\\.|[^"\\])*)"/y],
  ["regex", /%([^%]+)%/y],
  ["ellipsis", /\.{3}/y],
  ["symbol", /&&|\|\||[(),]/y],
  ["operator", /[!><]=|[=<>]/y],
  ["word", /[^\s(),&|=<>!"%$]+/y],
];

/**
 * Split the inside of a structured filter pattern into tokens.
 */
export function simLogsPatternTokens(
  pattern: string,
): readonly SimLogsPatternToken[] {
  const tokens: SimLogsPatternToken[] = [];
  let index = 0;

  while (index < pattern.length) {
    if (/\s/.test(pattern.charAt(index))) {
      index += 1;
      continue;
    }

    const read = readToken(pattern, index);

    tokens.push(read.token);
    index += read.length;
  }

  return tokens;
}

/**
 * Read the token starting at one position.
 */
function readToken(
  pattern: string,
  index: number,
): { readonly token: SimLogsPatternToken; readonly length: number } {
  for (const [kind, shape] of tokenShapes) {
    shape.lastIndex = index;

    const found = shape.exec(pattern);

    if (found !== null) {
      const [whole, inside = whole] = found;

      return { token: { kind, text: inside }, length: whole.length };
    }
  }

  throw simLogsInvalidFilterPattern(`could not read "${pattern.slice(index)}"`);
}
