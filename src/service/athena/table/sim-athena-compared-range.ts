import type { SimAthenaColumnConstraint } from "./sim-athena-column-constraint.js";
import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";
import { simAthenaStandsAsTerm } from "./sim-athena-standing-term.js";

/** Whether a value sits on the right side of one bound. */
type SimAthenaBoundTest = (value: string, bound: string) => boolean;

const boundTests: ReadonlyMap<string, SimAthenaBoundTest> = new Map([
  [">", (value, bound): boolean => value > bound],
  [">=", (value, bound): boolean => value >= bound],
  ["<", (value, bound): boolean => value < bound],
  ["<=", (value, bound): boolean => value <= bound],
]);

/**
 * The range `column BETWEEN 'a' AND 'b'`, `column >= 'a'` or one of the other
 * three inequalities compares to.
 *
 * Both bounds are string literals, and values compare as strings do. A bound
 * that is any other expression answers with nothing and leaves the column
 * unfiltered.
 */
export function simAthenaComparedRange(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
): SimAthenaColumnConstraint | undefined {
  const operator = tokens.at(position + 1);

  if (operator?.kind === "word" && operator.text === "between") {
    return between(tokens, position);
  }

  const orEqual = isSymbol(tokens.at(position + 2), "=");
  const symbol = `${operator?.text ?? ""}${orEqual ? "=" : ""}`;
  const holds =
    operator?.kind === "symbol" ? boundTests.get(symbol) : undefined;
  const end = position + (orEqual ? 3 : 2);
  const bound = tokens.at(end);

  if (
    holds === undefined ||
    bound?.kind !== "literal" ||
    !simAthenaStandsAsTerm(tokens, position, end)
  ) {
    return undefined;
  }

  return { values: undefined, allows: (value) => holds(value, bound.text) };
}

/** Read `BETWEEN 'a' AND 'b'`, both ends included. */
function between(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
): SimAthenaColumnConstraint | undefined {
  const lower = tokens.at(position + 2);
  const and = tokens.at(position + 3);
  const upper = tokens.at(position + 4);

  if (
    lower?.kind !== "literal" ||
    and?.kind !== "word" ||
    and.text !== "and" ||
    upper?.kind !== "literal" ||
    !simAthenaStandsAsTerm(tokens, position, position + 4)
  ) {
    return undefined;
  }

  return {
    values: undefined,
    allows: (value) => value >= lower.text && value <= upper.text,
  };
}

function isSymbol(token: SimAthenaSqlToken | undefined, text: string): boolean {
  return token?.kind === "symbol" && token.text === text;
}
