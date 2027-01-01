import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";

/**
 * One token of a metric math expression.
 */
export interface SimCloudWatchMathToken {
  readonly kind: "number" | "text" | "name" | "symbol";
  readonly text: string;
}

// Each repetition consumes characters no other can, so matching is linear.
// oxlint-disable security/detect-unsafe-regex
const tokenPattern =
  /\s*(?:(?<number>\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)|(?<name>[A-Za-z_]\w*)|(?<text>"[^"]*"|'[^']*')|(?<symbol>&&|\|\||[=!<>]=|[-+*/^<>()[\],]))/y;
// oxlint-enable security/detect-unsafe-regex

/** The spelled-out operators, and the symbols they stand for. */
const wordOperators: ReadonlyMap<string, string> = new Map([
  ["AND", "&&"],
  ["OR", "||"],
]);

/**
 * Split a metric math expression into tokens.
 */
export function simCloudWatchMathTokens(
  expression: string,
): readonly SimCloudWatchMathToken[] {
  const tokens: SimCloudWatchMathToken[] = [];
  const pattern = new RegExp(tokenPattern);
  const text = expression.trimEnd();

  while (pattern.lastIndex < text.length) {
    const start = pattern.lastIndex;
    const groups = pattern.exec(text)?.groups;

    if (groups === undefined) {
      throw simCloudWatchMathError(
        `"${text.slice(start).trimStart()}" in "${text}" cannot be read.`,
      );
    }

    tokens.push(token(groups));
  }

  return tokens;
}

function token(
  groups: Readonly<Record<string, string | undefined>>,
): SimCloudWatchMathToken {
  const { number, name = "", text, symbol } = groups;

  if (number !== undefined) {
    return { kind: "number", text: number };
  }

  if (text !== undefined) {
    return { kind: "text", text: text.slice(1, -1) };
  }

  const operator = symbol ?? wordOperators.get(name);

  return operator === undefined
    ? { kind: "name", text: name }
    : { kind: "symbol", text: operator };
}
