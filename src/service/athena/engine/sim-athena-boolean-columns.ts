import { isRecord } from "../../../util/type-guard/record.js";
import {
  simAthenaFunctionName,
  simAthenaSelectItems,
} from "./sim-athena-round-scales.js";

/** The shims whose answer Trino types as a `boolean`. */
const booleanFunctions = new Set(["starts_with", "regexp_like", "contains"]);

/**
 * The operators whose answer Trino types as a `boolean`.
 *
 * `NOT` arrives as a unary operator over a bare operand and as a call named
 * `not` over a parenthesised one.
 */
const booleanOperators = new Set([
  "=",
  "!=",
  "<>",
  "<",
  ">",
  "<=",
  ">=",
  "AND",
  "OR",
  "LIKE",
  "NOT LIKE",
  "IN",
  "NOT IN",
  "IS",
  "IS NOT",
  "BETWEEN",
  "NOT BETWEEN",
  "NOT",
]);

/**
 * The positions of the result columns whose expression answers a boolean.
 *
 * SQLite has no boolean type. `starts_with(path, '/a')` and `path = '/a'` both
 * answer `1` or `0` there, and a computed column is typed by its first value,
 * which makes it a `bigint`. Trino types it `boolean` and renders it `true` or
 * `false`. The statement is the only thing that says which columns those are,
 * so they are read off the syntax tree with the scales.
 *
 * Only the expression at the top of a select item is read. A `CASE` answering
 * a boolean in each arm stays a `bigint`.
 */
export function simAthenaBooleanColumns(ast: unknown): ReadonlySet<number> {
  const booleans = new Set<number>();

  for (const [index, item] of simAthenaSelectItems(ast).entries()) {
    const expression = isRecord(item) ? item["expr"] : undefined;

    if (isRecord(expression) && isBoolean(expression)) {
      booleans.add(index);
    }
  }

  return booleans;
}

function isBoolean(expression: Record<string, unknown>): boolean {
  const operator = expression["operator"];

  switch (expression["type"]) {
    case "bool": {
      return true;
    }
    case "binary_expr":
    case "unary_expr": {
      return (
        typeof operator === "string" &&
        booleanOperators.has(operator.toUpperCase())
      );
    }
    case "function": {
      const name = simAthenaFunctionName(expression);

      return name === "not" || booleanFunctions.has(name);
    }
    default: {
      return false;
    }
  }
}
