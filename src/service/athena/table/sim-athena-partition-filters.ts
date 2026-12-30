import {
  simAthenaNamedValues,
  type SimAthenaColumnConstraint,
} from "./sim-athena-column-constraint.js";
import { simAthenaComparedRange } from "./sim-athena-compared-range.js";
import { simAthenaComparedValues } from "./sim-athena-compared-values.js";
import { simAthenaDisjunctivePositions } from "./sim-athena-disjunctive-positions.js";
import {
  simAthenaFilteringPositions,
  simAthenaWherePositions,
} from "./sim-athena-filtering-positions.js";
import { simAthenaNegatedColumns } from "./sim-athena-negated-columns.js";
import { simAthenaOuterJoinSpans } from "./sim-athena-outer-joins.js";
import {
  simAthenaReadFilters,
  type SimAthenaColumnFilter,
} from "./sim-athena-read-filters.js";
import {
  simAthenaQueryBlocks,
  type SimAthenaQueryBlocks,
} from "./sim-athena-query-blocks.js";
import {
  simAthenaSqlTokens,
  type SimAthenaSqlToken,
} from "./sim-athena-sql-tokens.js";
import {
  simAthenaTableReads,
  simAthenaUnionOfReads,
  type SimAthenaNamedTable,
} from "./sim-athena-table-reads.js";

export type { SimAthenaNamedTable } from "./sim-athena-table-reads.js";

/** The table a query filters, and the keys its filters can narrow. */
export interface SimAthenaFilteredTable extends SimAthenaNamedTable {
  readonly partitionKeys: readonly {
    readonly Name: string;
    readonly Type?: string | undefined;
  }[];
}

/**
 * The partition values a query leaves in for one table.
 *
 * Values are read from `column = 'value'` and `column IN ('a', 'b')`. Ranges
 * are read from `column BETWEEN 'a' AND 'b'` and from `<`, `<=`, `>` and `>=`,
 * on a key holding strings. Values count only in a `WHERE` or an `ON` clause, outside any `CASE` and any function's
 * arguments. A comparison in the select list picks a value out of each row
 * and leaves every row in. An `OR` leaves unread everything inside
 * the brackets it sits in (the whole `SELECT`, outside any brackets). A value
 * under one arm constrains nothing on its own. A value beside the brackets,
 * joined to them by `AND`, still constrains the rows the query reads.
 *
 * A `NOT` leaves the columns it reaches unconstrained in its own `SELECT`. A
 * negated value names the partition the query does not want, and reading it as
 * a constraint would answer from the wrong prefixes. A negation on any other
 * column leaves the partition constraints as true as they were.
 *
 * Two constraints on one column of one read are intersected, since a query
 * carrying both wants the rows they agree on. A qualified column, as in
 * `a.day`, constrains only the read its qualifier names. So a self-join
 * pinning `a.day` and `b.day` to two days reads both.
 *
 * A filter constrains only the reads of its own `SELECT`, and the reads inside
 * a subquery in that `SELECT`'s `FROM` where the subquery passes the column
 * through. In the `ON` of an outer join it constrains only the side whose rows
 * the join can drop. A comparison used as an operand, as in
 * `(day = 'a') = false`, constrains nothing. A table read more than once (in a
 * subquery, a `UNION` or a common table expression) reads the union of what
 * each read asks for. One read with no filter on a column reads every value
 * of it.
 *
 * A range is held to more than that. It counts in a `WHERE` clause alone, and
 * constrains only the reads directly in its own `SELECT`.
 *
 * Not reading a filter is always safe. It leaves every projected partition in,
 * which is the answer a query with no filter gets anyway.
 */
export class SimAthenaPartitionFilters {
  readonly #byColumn: ReadonlyMap<string, SimAthenaColumnConstraint>;

  constructor(byColumn: ReadonlyMap<string, SimAthenaColumnConstraint>) {
    this.#byColumn = byColumn;
  }

  /** The values this query names for one column, where it names any. */
  valuesFor(columnName: string): readonly string[] | undefined {
    return this.#byColumn.get(columnName.toLowerCase())?.values;
  }

  /** Whether this query reads the partitions holding this value. */
  allows(columnName: string, value: string): boolean {
    return this.#byColumn.get(columnName.toLowerCase())?.allows(value) ?? true;
  }
}

/**
 * Read the partition filters one query puts on one table.
 */
export function simAthenaPartitionFilters(
  sql: string,
  table: SimAthenaFilteredTable,
): SimAthenaPartitionFilters {
  const tokens = simAthenaSqlTokens(sql);

  if (tokens === undefined) {
    return new SimAthenaPartitionFilters(new Map());
  }

  const blocks = simAthenaQueryBlocks(tokens);
  const byBlock = blockFilters(tokens, blocks, stringKeys(table));
  const reads = simAthenaTableReads(sql, tokens, blocks, table).map((read) =>
    simAthenaReadFilters(tokens, byBlock, blocks, read),
  );

  return new SimAthenaPartitionFilters(simAthenaUnionOfReads(reads));
}

/**
 * The partition keys a range of string literals can narrow.
 *
 * A key of any other type orders its values another way, as `9` and `10` sort
 * on an `int` key.
 */
function stringKeys(table: SimAthenaFilteredTable): ReadonlySet<string> {
  return new Set(
    table.partitionKeys
      .filter((key) => /^\s*(string|varchar)\b/iu.test(key.Type ?? "string"))
      .map((key) => key.Name.toLowerCase()),
  );
}

/** The filters each `SELECT` puts on the tables it reads directly. */
function blockFilters(
  tokens: readonly SimAthenaSqlToken[],
  blocks: SimAthenaQueryBlocks,
  rangeColumns: ReadonlySet<string>,
): ReadonlyMap<number, readonly SimAthenaColumnFilter[]> {
  const byBlock = new Map<number, SimAthenaColumnFilter[]>();
  const filtering = simAthenaFilteringPositions(tokens);
  const inWhere = simAthenaWherePositions(tokens);
  const spans = simAthenaOuterJoinSpans(tokens);
  const disjunctive = simAthenaDisjunctivePositions(tokens);

  for (const [position, token] of tokens.entries()) {
    if (token.kind !== "word" && token.kind !== "quoted") {
      continue;
    }

    if (!filtering.has(position) || disjunctive.has(position)) {
      continue;
    }

    const column = token.text.toLowerCase();
    const values = simAthenaComparedValues(tokens, position);
    const constraint =
      values === undefined
        ? inWhere.has(position) && rangeColumns.has(column)
          ? simAthenaComparedRange(tokens, position)
          : undefined
        : simAthenaNamedValues(values);

    if (constraint === undefined) {
      continue;
    }

    const block = blocks.blockOf.at(position) ?? 0;
    const filters = byBlock.get(block) ?? [];

    filters.push({
      column,
      block,
      position,
      constraint,
      range: values === undefined,
      span: spans.get(position),
    });
    byBlock.set(block, filters);
  }

  for (const { name, position } of simAthenaNegatedColumns(tokens)) {
    const block = blocks.blockOf.at(position) ?? 0;
    const filters = byBlock.get(block) ?? [];

    byBlock.set(
      block,
      filters.filter((filter) => filter.column !== name),
    );
  }

  return byBlock;
}
