import {
  SimSsmInvalidFilterKey,
  SimSsmInvalidFilterOption,
  SimSsmInvalidFilterValue,
} from "../../error/sim-ssm-query.error.js";
import type { SimSsmParameterFilter } from "../parameter/query.command.js";
import type {
  SimSsmFilterKey,
  SimSsmFilterOption,
} from "./sim-ssm-parameter-filter-keys.js";

const maxValues = 50;
const maxValueLength = 1024;

/**
 * Refuse a filter key the operation cannot filter by.
 */
export function simSsmInvalidFilterKey(
  operation: string,
  filter: SimSsmParameterFilter,
): SimSsmInvalidFilterKey {
  return new SimSsmInvalidFilterKey(
    `'${filter.Key ?? ""}' is not a filter key ${operation} takes`,
  );
}

/**
 * The comparison a filter asks for, or the first its key takes.
 */
export function simSsmFilterOption<TOption extends SimSsmFilterOption>(
  filter: SimSsmParameterFilter,
  options: readonly TOption[],
): TOption {
  const option = options.find(
    (candidate) => candidate === (filter.Option ?? options[0]),
  );

  if (option === undefined) {
    throw new SimSsmInvalidFilterOption(
      `Filter key '${filter.Key ?? ""}' takes the options ` +
        `${options.join(", ")}, and was given '${filter.Option ?? ""}'`,
    );
  }

  return option;
}

/**
 * The values a filter compares with.
 */
export function simSsmFilterValues(
  filter: SimSsmParameterFilter,
): readonly string[] {
  const values = filter.Values ?? [];

  if (
    values.length === 0 ||
    values.length > maxValues ||
    values.some((value) => value === "" || value.length > maxValueLength)
  ) {
    throw new SimSsmInvalidFilterValue(
      `Filter key '${filter.Key ?? ""}' needs between 1 and ` +
        `${String(maxValues)} values, of 1 to ${String(maxValueLength)} characters`,
    );
  }

  return values;
}

/**
 * Whether one read value matches any of a filter's values.
 */
export function simSsmFilterMatcher(
  filter: SimSsmParameterFilter,
  key: SimSsmFilterKey,
): (read: string | undefined) => boolean {
  const option = simSsmFilterOption(filter, key.options);
  const values = simSsmFilterValues(filter);

  return (read) =>
    read !== undefined && values.some((value) => compares(option, read, value));
}

function compares(
  option: SimSsmFilterOption,
  read: string,
  value: string,
): boolean {
  if (option === "BeginsWith") {
    return read.startsWith(value);
  }

  return option === "Contains" ? read.includes(value) : read === value;
}
