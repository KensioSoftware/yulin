import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import {
  readSimLogsPatternComparison,
  type SimLogsPatternValue,
} from "./sim-logs-pattern-comparison.js";
import type {
  SimLogsPatternReader,
  SimLogsPatternTest,
} from "./sim-logs-pattern-reader.js";

/**
 * One column of a space-delimited pattern.
 *
 * A column with no name is reported by its position.
 */
export interface SimLogsDelimitedColumn {
  readonly name: string | undefined;
  readonly test: SimLogsPatternTest<SimLogsPatternValue>;
}

/**
 * The columns of a space-delimited pattern, either side of its `...`.
 */
export interface SimLogsDelimitedColumns {
  readonly before: readonly SimLogsDelimitedColumn[];
  readonly after: readonly SimLogsDelimitedColumn[];
  readonly hasEllipsis: boolean;
}

/**
 * Read the columns of a space-delimited pattern.
 *
 * `[]` has no columns and takes any line, the way `[...]` does.
 */
export function readSimLogsDelimitedColumns(
  reader: SimLogsPatternReader,
): SimLogsDelimitedColumns {
  if (reader.atEnd) {
    return { before: [], after: [], hasEllipsis: true };
  }

  const before: SimLogsDelimitedColumn[] = [];
  const after: SimLogsDelimitedColumn[] = [];
  let side = before;

  do {
    if (!reader.accept("ellipsis", "...")) {
      side.push(readColumn(reader));
      continue;
    }

    if (side === after) {
      throw simLogsInvalidFilterPattern("a pattern may have only one ...");
    }

    side = after;
  } while (reader.accept("symbol", ","));

  reader.finish();

  return { before, after, hasEllipsis: side === after };
}

/**
 * The test of a column that takes any field.
 */
function anything(): boolean {
  return true;
}

/**
 * Read one column, which is blank, a name, or conditions on one name.
 */
function readColumn(reader: SimLogsPatternReader): SimLogsDelimitedColumn {
  if (reader.atEnd || isComma(reader)) {
    return { name: undefined, test: anything };
  }

  const names = new Set<string>();
  const test = reader.expression<SimLogsPatternValue>(() => {
    names.add(reader.take("a field name", "word").text);

    if (reader.peek()?.kind !== "operator") {
      return anything;
    }

    return readSimLogsPatternComparison(reader);
  });
  const [name] = names;

  if (names.size > 1) {
    throw simLogsInvalidFilterPattern(
      `one field was given two names, ${[...names].join(" and ")}`,
    );
  }

  return { name, test };
}

function isComma(reader: SimLogsPatternReader): boolean {
  const next = reader.peek();

  return next?.kind === "symbol" && next.text === ",";
}
