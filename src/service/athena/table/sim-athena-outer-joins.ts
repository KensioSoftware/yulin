import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";

/** The token positions a filter's reads sit between, both ends left out. */
export interface SimAthenaReadSpan {
  readonly after: number;
  readonly before: number;
}

/** One `JOIN` still waiting for its `ON`. */
interface SimAthenaOpenJoin {
  readonly position: number;

  /** The word saying which side is kept, or any other word before `JOIN`. */
  readonly side: string;

  /** Where the tables on the left of the join start. */
  readonly leftFrom: number;
}

/** What has been read of one bracket's `FROM` clause. */
interface SimAthenaFromFrame {
  from: number;
  joins: SimAthenaOpenJoin[];
  span: SimAthenaReadSpan | undefined;
}

/** The joins that take no `ON`. */
const unconditionalJoins = new Set(["cross", "natural"]);

/**
 * The reads a term in the `ON` of an outer join can narrow, by the position of
 * each token in that `ON`.
 *
 * An outer join answers with every row of the side it keeps, whether or not
 * the `ON` holds. A term there narrows only the other side, which is the right
 * of a `LEFT JOIN` and the left of a `RIGHT JOIN`. A `FULL JOIN` keeps both
 * sides, and its span holds no read at all.
 *
 * A position with no span is in a `WHERE`, or in the `ON` of an inner join. A
 * subquery inside an `ON` has a `FROM` and a `WHERE` of its own, and its
 * positions have no span either.
 */
export function simAthenaOuterJoinSpans(
  tokens: readonly SimAthenaSqlToken[],
): ReadonlyMap<number, SimAthenaReadSpan> {
  const spans = new Map<number, SimAthenaReadSpan>();
  const frames: SimAthenaFromFrame[] = [frameAt(0, undefined)];

  for (const [position, token] of tokens.entries()) {
    const frame = frames.at(-1) ?? frameAt(position, undefined);

    if (frame.span !== undefined) {
      spans.set(position, frame.span);
    }

    if (token.kind === "symbol" && token.text === "(") {
      frames.push(frameAt(position, frame.span));
    } else if (token.kind === "symbol" && token.text === ")") {
      frames.length = Math.max(1, frames.length - 1);
    } else if (token.kind === "word") {
      readWord(tokens, position, token.text, frame);
    }
  }

  return spans;
}

function frameAt(
  from: number,
  span: SimAthenaReadSpan | undefined,
): SimAthenaFromFrame {
  return { from, joins: [], span };
}

/** Move one frame on by the word at this position. */
function readWord(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
  word: string,
  frame: SimAthenaFromFrame,
): void {
  switch (word) {
    case "select":
    case "where": {
      Object.assign(frame, frameAt(position, undefined));
      break;
    }
    case "join": {
      openJoin(tokens, position, frame);
      break;
    }
    case "on": {
      frame.span = spanOf(frame.joins.pop(), position);
      break;
    }
    case "using": {
      frame.joins.pop();
      break;
    }
    default:
  }
}

/** Start a join, which leaves the `ON` of the one before it. */
function openJoin(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
  frame: SimAthenaFromFrame,
): void {
  const side = joinSide(tokens, position);
  const leftFrom = frame.joins.at(-1)?.position ?? frame.from;

  frame.span = undefined;

  if (!unconditionalJoins.has(side)) {
    frame.joins.push({ position, side, leftFrom });
  }
}

/**
 * The word before `JOIN` or `OUTER JOIN`, which says what kind it is.
 *
 * A `NATURAL LEFT JOIN` answers `natural`, as it takes no `ON`.
 */
function joinSide(
  tokens: readonly SimAthenaSqlToken[],
  position: number,
): string {
  const outer = tokens.at(position - 1)?.text === "outer";
  const words = tokens.slice(0, outer ? position - 1 : position);

  return words.at(-2)?.text === "natural"
    ? "natural"
    : (words.at(-1)?.text ?? "");
}

/** Where the reads this join's `ON` can narrow sit, for an outer join. */
function spanOf(
  join: SimAthenaOpenJoin | undefined,
  on: number,
): SimAthenaReadSpan | undefined {
  if (join === undefined) {
    return undefined;
  }

  switch (join.side) {
    case "left": {
      return { after: join.position, before: on };
    }
    case "right": {
      return { after: join.leftFrom, before: join.position };
    }
    case "full": {
      return { after: on, before: on };
    }
    default: {
      return undefined;
    }
  }
}
