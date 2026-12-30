import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";

/** The symbols that may follow a term, or a bracket around one. */
const closingSymbols = new Set([")", ",", ";"]);

/** The symbols that may come before a bracket around a term. */
const openingSymbols = new Set(["(", ","]);

/** The words that test what comes before them. */
const testingWords = new Set(["between", "in", "is", "like", "not"]);

/**
 * Whether a comparison is a whole term of its own `WHERE` clause.
 *
 * `'x' || day >= 'a'` and `day >= 'a' || 'b'` compare something other than the
 * column and the literal. `(day >= 'a') = false` and `(day >= 'a') IS NULL`
 * keep the rows the comparison rejects. An operator beside the comparison, or
 * beside any bracket around it, is what gives each of them away.
 *
 * Only the brackets inside the comparison's own `SELECT` are looked at. In
 * `total = (SELECT ... WHERE day >= 'a')` the operator takes the subquery's
 * answer, and the comparison still decides which rows the subquery reads.
 */
export function simAthenaStandsAsTerm(
  tokens: readonly SimAthenaSqlToken[],
  start: number,
  end: number,
): boolean {
  const opening = outsideOpening(tokens, start);

  return (
    opensTerm(tokens, start, opening) && closesTerm(tokens, end, opening.length)
  );
}

/** The token before each bracket around the comparison, innermost first. */
function outsideOpening(
  tokens: readonly SimAthenaSqlToken[],
  start: number,
): readonly (SimAthenaSqlToken | undefined)[] {
  return enclosing(tokens.slice(0, start).toReversed(), ")", "(");
}

/** Whether nothing before the comparison takes it as an operand. */
function opensTerm(
  tokens: readonly SimAthenaSqlToken[],
  start: number,
  opening: readonly (SimAthenaSqlToken | undefined)[],
): boolean {
  let first = start;

  while (tokens[first - 1]?.text === "." && first >= 2) {
    first -= 2;
  }

  const before = tokens[first - 1];

  if (before?.kind === "symbol" && before.text !== "(") {
    return false;
  }

  return opening.every(
    (outside) => outside?.kind !== "symbol" || openingSymbols.has(outside.text),
  );
}

/** Whether nothing after the comparison takes it as an operand. */
function closesTerm(
  tokens: readonly SimAthenaSqlToken[],
  end: number,
  brackets: number,
): boolean {
  const after = tokens[end + 1];

  if (after?.kind === "symbol" && !closingSymbols.has(after.text)) {
    return false;
  }

  return enclosing(tokens.slice(end + 1), "(", ")")
    .slice(0, brackets)
    .every((outside) =>
      outside?.kind === "symbol"
        ? closingSymbols.has(outside.text)
        : outside?.kind !== "word" || !testingWords.has(outside.text),
    );
}

/**
 * The token just outside each bracket around the comparison, walking away
 * from it.
 *
 * `into` starts a bracket group on the way and `out` ends one, so an `out`
 * with no `into` before it belongs to a bracket around the comparison. Walking
 * back stops at the comparison's own `SELECT`.
 */
function enclosing(
  walked: readonly SimAthenaSqlToken[],
  into: string,
  out: string,
): readonly (SimAthenaSqlToken | undefined)[] {
  const outside: (SimAthenaSqlToken | undefined)[] = [];
  let depth = 0;

  for (const [position, token] of walked.entries()) {
    if (depth === 0 && token.kind === "word" && token.text === "select") {
      break;
    }

    if (token.kind !== "symbol") {
      continue;
    }

    if (token.text === into) {
      depth += 1;
    } else if (token.text === out && depth > 0) {
      depth -= 1;
    } else if (token.text === out) {
      outside.push(walked[position + 1]);
    }
  }

  return outside;
}
