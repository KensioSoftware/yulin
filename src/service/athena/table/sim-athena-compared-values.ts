import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";
import { simAthenaStandsAsTerm } from "./sim-athena-standing-term.js";

/**
 * The literal values `column = 'value'` or `column IN (...)` compares to.
 *
 * A comparison used as an operand answers with nothing. The value
 * `day = '2026-08' || '-26'` compares to is more than its first literal, and
 * `(day = 'a') = false` keeps the rows the comparison rejects.
 */
export function simAthenaComparedValues(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
): readonly string[] | undefined {
  const operator = tokens.at(position + 1);

  if (operator?.kind === "symbol" && operator.text === "=") {
    const value = tokens.at(position + 2);

    return value?.kind === "literal" &&
      simAthenaStandsAsTerm(tokens, position, position + 2)
      ? [value.text]
      : undefined;
  }

  if (operator?.kind !== "word" || operator.text !== "in") {
    return undefined;
  }

  const values = literalList(tokens, position + 2);

  if (values === undefined) {
    return undefined;
  }

  // Each value has a bracket or a comma before it, and one bracket closes.
  const end = position + 2 + 2 * values.length;

  return simAthenaStandsAsTerm(tokens, position, end) ? values : undefined;
}

/**
 * Read `('a', 'b')` starting at its opening bracket.
 *
 * Anything else in the brackets, such as a subquery, answers with nothing and
 * leaves the column unfiltered.
 */
function literalList(
  tokens: readonly SimAthenaSqlToken[],
  start: number,
): readonly string[] | undefined {
  if (tokens.at(start)?.text !== "(") {
    return undefined;
  }

  const values: string[] = [];
  let cursor = start + 1;

  while (cursor < tokens.length) {
    const value = tokens.at(cursor);

    if (value?.kind !== "literal") {
      return undefined;
    }

    values.push(value.text);
    cursor += 1;

    const separator = tokens.at(cursor);

    if (separator?.text === ")") {
      return values;
    }

    if (separator?.text !== ",") {
      return undefined;
    }

    cursor += 1;
  }

  return undefined;
}
