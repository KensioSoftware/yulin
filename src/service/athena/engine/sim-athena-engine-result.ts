// A result row is an array in the statement's own column order, so every
// read of one is by a position worked out at run time.
// oxlint-disable security/detect-object-injection
import type { DatabaseSync, SQLOutputValue, StatementSync } from "node:sqlite";

import type { SimAthenaDeclaredColumn } from "../result/sim-athena-declared-result.js";
import { SimAthenaResolvedResult } from "../result/sim-athena-resolved-result.js";
import { simAthenaResultColumns } from "./sim-athena-result-columns.js";
import { simAthenaRoundedText } from "./sim-athena-round-scales.js";
import {
  simAthenaEvaluationFailure,
  simAthenaPreparationFailure,
} from "./sim-athena-statement-failure.js";
import type { SimAthenaLoadedTable } from "./sim-athena-table-rows.js";

/** What one statement is run and read back with. */
export interface SimAthenaEngineResultRun {
  readonly database: DatabaseSync;
  readonly sql: string;
  readonly loaded: readonly SimAthenaLoadedTable[];

  /** The decimal places each result column was rounded to, by position. */
  readonly scales: ReadonlyMap<number, number>;

  /** The positions of the result columns that answer a boolean. */
  readonly booleans: ReadonlySet<number>;
}

/**
 * Run one translated statement and read its answer back as a result set.
 *
 * The rows come back as arrays rather than as objects, because a statement is
 * free to answer with two columns of one name and an object would keep one of
 * them.
 *
 * A call to a function SQLite has no definition for fails as the statement is
 * prepared, and an error while stepping through the rows fails it too. Each
 * comes out as a `SimAthenaStatementFailure`, which fails the query.
 */
export function simAthenaEngineResult(
  run: SimAthenaEngineResultRun,
): SimAthenaResolvedResult {
  const statement = prepared(run.database, run.sql);

  statement.setReturnArrays(true);

  // A whole number comes back as a BigInt, because SQLite holds a 64 bit
  // integer and reading one past what a double represents exactly raises
  // otherwise. A Parquet `bigint` column is what carries values that large.
  // Every one of them renders the same either way.
  statement.setReadBigInts(true);

  const rows = allRows(statement);
  const columns = simAthenaResultColumns(
    statement.columns(),
    rows,
    run.loaded,
    run.scales,
    run.booleans,
  );

  return new SimAthenaResolvedResult({
    columns,
    rows: rows.map((row) =>
      columns.map((column, index) =>
        renderedCell(row[index], column, run.scales.get(index)),
      ),
    ),
  });
}

function prepared(database: DatabaseSync, sql: string): StatementSync {
  try {
    return database.prepare(sql);
  } catch (error) {
    throw simAthenaPreparationFailure(error);
  }
}

function allRows(statement: StatementSync): readonly SQLOutputValue[][] {
  try {
    return statement.all() as unknown as readonly SQLOutputValue[][];
  } catch (error) {
    throw simAthenaEvaluationFailure(error);
  }
}

/**
 * One value as `GetQueryResults` carries it, with the scale its column was
 * rounded to where the statement asked for one.
 */
function renderedCell(
  value: SQLOutputValue | undefined,
  column: SimAthenaDeclaredColumn,
  scale: number | undefined,
): string {
  const text = rendered(value, column);

  return scale === undefined || text === ""
    ? text
    : simAthenaRoundedText(value, scale);
}

/**
 * One value as `GetQueryResults` carries it.
 *
 * A boolean column is stored as a whole number, because SQLite has nothing
 * else to store it as, and the Glue type is what says to write it back out as
 * `true` or `false`. Real Athena leaves a null out of a result row altogether
 * and this simulation has no way to say so, so a null reads as an empty
 * string.
 */
function rendered(
  value: SQLOutputValue | undefined,
  column: SimAthenaDeclaredColumn,
): string {
  if (value === null || value === undefined) {
    return "";
  }

  if (column.type === "boolean") {
    return value === 0 || value === 0n ? "false" : "true";
  }

  if (typeof value === "string") {
    return value;
  }

  return value instanceof Uint8Array
    ? new TextDecoder().decode(value)
    : String(value);
}
