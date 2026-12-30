import type { SimAthenaColumnConstraint } from "./sim-athena-column-constraint.js";
import type { SimAthenaReadSpan } from "./sim-athena-outer-joins.js";
import { simAthenaPassesColumn } from "./sim-athena-passed-columns.js";
import type { SimAthenaQueryBlocks } from "./sim-athena-query-blocks.js";
import {
  simAthenaNames,
  type SimAthenaQualifier,
} from "./sim-athena-read-alias.js";
import type { SimAthenaSqlToken } from "./sim-athena-sql-tokens.js";
import {
  simAthenaNarrow,
  type SimAthenaColumnConstraints,
  type SimAthenaTableRead,
} from "./sim-athena-table-reads.js";

/** One comparison the partitions can be narrowed by, and its qualifier. */
export interface SimAthenaColumnFilter {
  readonly column: string;

  /** The `SELECT` the filter belongs to. */
  readonly block: number;

  /** Where the column is named, by token position. */
  readonly position: number;
  readonly constraint: SimAthenaColumnConstraint;

  /** Whether this compares to a range, and names no values. */
  readonly range: boolean;

  /** Where the reads it can narrow sit, in the `ON` of an outer join. */
  readonly span: SimAthenaReadSpan | undefined;
}

/**
 * The filters on one read of a table, from its own `SELECT` and from every
 * query a subquery in `FROM` sits in.
 *
 * A qualified filter narrows the read only where its qualifier names it. In
 * the read's own `SELECT` that is the read's alias, or the table's name where
 * it has none. Further out it is the alias of the subquery holding the read.
 * A qualifier naming a database (`db.t.day`) also needs the read to name that
 * database. A qualifier naming anything else (another table, another alias of
 * this one, a row column) leaves the read as wide as it was.
 *
 * A filter around a subquery narrows a read inside it only where the subquery
 * passes the column through. One answering `min(day) AS day` needs every
 * partition to work it out. A range narrows only the reads in its own
 * `SELECT`.
 *
 * A filter in the `ON` of an outer join narrows only the reads on the side
 * whose rows the join can drop.
 */
export function simAthenaReadFilters(
  tokens: readonly SimAthenaSqlToken[],
  byBlock: ReadonlyMap<number, readonly SimAthenaColumnFilter[]>,
  blocks: SimAthenaQueryBlocks,
  read: SimAthenaTableRead,
): SimAthenaColumnConstraints {
  const byColumn: SimAthenaColumnConstraints = new Map();
  let cursor: number | undefined = read.block;
  let named: SimAthenaQualifier | undefined = read;
  const passed: ((column: string) => boolean)[] = [];

  while (cursor !== undefined) {
    const filters = byBlock.get(cursor) ?? [];

    for (const filter of filters) {
      if (
        reaches(filter, read) &&
        simAthenaNames(tokens, filter.position, named) &&
        passed.every((passes) => passes(filter.column))
      ) {
        simAthenaNarrow(byColumn, filter.column, filter.constraint);
      }
    }

    const block = cursor;
    const inside = named;
    const alias = blocks.aliasOf.get(block);

    passed.push((column) =>
      simAthenaPassesColumn(tokens, blocks, block, column, inside),
    );

    named =
      alias === undefined ? undefined : { name: alias, database: undefined };
    cursor = blocks.outerOf.get(cursor);
  }

  return byColumn;
}

/** Whether a filter can say anything about a read where this one sits. */
function reaches(
  { range, span, block }: SimAthenaColumnFilter,
  read: SimAthenaTableRead,
): boolean {
  if (range && block !== read.block) {
    return false;
  }

  return (
    span === undefined ||
    (read.position > span.after && read.position < span.before)
  );
}
