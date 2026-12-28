import {
  type SimLogsDelimitedField,
  simLogsDelimitedFields,
} from "./sim-logs-delimited-fields.js";
import {
  readSimLogsDelimitedColumns,
  type SimLogsDelimitedColumns,
} from "./sim-logs-delimited-columns.js";
import { simLogsInvalidFilterPattern } from "./sim-logs-filter-pattern-error.js";
import { simLogsPatternNumber } from "./sim-logs-pattern-comparison.js";
import { SimLogsPatternReader } from "./sim-logs-pattern-reader.js";
import type {
  SimLogsCompiledPattern,
  SimLogsPatternMatch,
} from "./sim-logs-structured-pattern.js";

/**
 * A space-delimited filter pattern, such as `[ip, ..., status_code = 5*, size]`.
 *
 * Each column of the pattern takes one field of the log event, and `...` takes
 * however many are left over. The last column takes the rest of the line where
 * the event has more fields than the pattern has columns, which is what makes
 * `[level = ERROR, message]` match a line of any length.
 */
export class SimLogsDelimitedPattern implements SimLogsCompiledPattern {
  readonly regexCount: number;
  readonly #columns: SimLogsDelimitedColumns;

  constructor(pattern: string) {
    if (!pattern.endsWith("]")) {
      throw simLogsInvalidFilterPattern(
        "a space-delimited pattern has to end with ]",
      );
    }

    const reader = new SimLogsPatternReader(pattern.slice(1, -1));

    this.regexCount = reader.regexCount;
    this.#columns = readSimLogsDelimitedColumns(reader);
  }

  match(message: string): SimLogsPatternMatch | undefined {
    const values = this.columnValues(message);

    if (values === undefined) {
      return undefined;
    }

    const extracted = new Map<string, string>();

    for (const [index, text] of values.entries()) {
      const column = this.columnAt(index, values.length);
      const passes =
        column?.test({ text, number: simLogsPatternNumber(text) }) ?? true;

      if (!passes) {
        return undefined;
      }

      extracted.set(`$${column?.name ?? String(index + 1)}`, text);
    }

    return {
      extractedValues: Object.fromEntries(extracted),
      read: (reference) => extracted.get(reference),
    };
  }

  checkReference(reference: string): void {
    if (!/^\$[\w-]+$/.test(reference)) {
      throw simLogsInvalidFilterPattern(
        `${reference} is not a field of a space-delimited pattern, such as ` +
          `$status_code or $1`,
      );
    }
  }

  /**
   * The text each column of the pattern takes, where the event has enough
   * fields to go round.
   */
  private columnValues(message: string): readonly string[] | undefined {
    const { before, after, hasEllipsis } = this.#columns;
    const fields = simLogsDelimitedFields(message);
    const columnCount = before.length + after.length;

    if (fields.length < columnCount) {
      return undefined;
    }

    if (hasEllipsis || fields.length === columnCount) {
      return fields.map((field) => field.text);
    }

    return withRemainder(message, fields, columnCount);
  }

  /**
   * The column a field falls in, where it is not one `...` stands for.
   */
  private columnAt(
    index: number,
    fieldCount: number,
  ): SimLogsDelimitedColumns["before"][number] | undefined {
    const { before, after } = this.#columns;

    return before.at(index) ?? after[index - (fieldCount - after.length)];
  }
}

/**
 * A field for every column, with the last one running to the end of the line.
 */
function withRemainder(
  message: string,
  fields: readonly SimLogsDelimitedField[],
  columnCount: number,
): readonly string[] {
  const last = columnCount - 1;

  return fields.slice(0, columnCount).map((field, index) => {
    if (index < last) {
      return field.text;
    }

    return message.slice(field.start).trimEnd();
  });
}
