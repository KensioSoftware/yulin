import type { SimAthenaColumnConstraint } from "./sim-athena-column-constraint.js";
import type { SimAthenaQueryBlocks } from "./sim-athena-query-blocks.js";
import type { SimAthenaQualifier } from "./sim-athena-read-alias.js";
import {
  simAthenaNarrow,
  type SimAthenaColumnConstraints,
  type SimAthenaTableRead,
} from "./sim-athena-table-reads.js";

/** One comparison the partitions can be narrowed by, and its qualifier. */
export interface SimAthenaColumnFilter {
  readonly column: string;
  readonly qualifier: SimAthenaQualifier | undefined;
  readonly constraint: SimAthenaColumnConstraint;

  /** Whether this compares to a range, and names no values. */
  readonly range: boolean;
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
 * A range narrows only the reads in its own `SELECT`. A subquery may answer
 * with a column of the same name that is no partition key, as in
 * `(SELECT min(day) AS day FROM t GROUP BY visitor) WHERE day >= 'x'`, and
 * needs every partition to work it out.
 */
export function simAthenaReadFilters(
  byBlock: ReadonlyMap<number, readonly SimAthenaColumnFilter[]>,
  blocks: SimAthenaQueryBlocks,
  read: SimAthenaTableRead,
): SimAthenaColumnConstraints {
  const byColumn: SimAthenaColumnConstraints = new Map();
  let cursor: number | undefined = read.block;
  let named: SimAthenaQualifier | undefined = read;

  while (cursor !== undefined) {
    const filters = byBlock.get(cursor) ?? [];

    for (const filter of filters) {
      const reaches = !filter.range || cursor === read.block;

      if (reaches && names(filter.qualifier, named)) {
        simAthenaNarrow(byColumn, filter.column, filter.constraint);
      }
    }

    const alias = blocks.aliasOf.get(cursor);

    named =
      alias === undefined ? undefined : { name: alias, database: undefined };
    cursor = blocks.outerOf.get(cursor);
  }

  return byColumn;
}

/** Whether a filter's qualifier, where it has one, names this read. */
function names(
  qualifier: SimAthenaQualifier | undefined,
  read: SimAthenaQualifier | undefined,
): boolean {
  if (qualifier === undefined) {
    return true;
  }

  return (
    qualifier.name === read?.name &&
    (qualifier.database === undefined || qualifier.database === read.database)
  );
}
