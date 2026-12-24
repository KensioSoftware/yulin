import { isDeepStrictEqual } from "node:util";

import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesIntrinsicFunction } from "./sim-states-intrinsic-function.type.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";

const maximumRangeLength = 1000;

/**
 * The intrinsic functions that build and read arrays.
 */
export const simStatesArrayIntrinsics: readonly (readonly [
  string,
  SimStatesIntrinsicFunction,
])[] = [
  ["States.Array", (values): JSONValue => values.all()],
  ["States.ArrayPartition", partition],
  ["States.ArrayContains", contains],
  ["States.ArrayRange", range],
  ["States.ArrayGetItem", getItem],
  ["States.ArrayLength", (values): JSONValue => values.take(1).array(0).length],
  ["States.ArrayUnique", unique],
];

function partition(values: SimStatesIntrinsicValues): JSONValue {
  const array = values.take(2).array(0);
  const size = values.integer(1);

  if (size < 1) {
    values.fail("needs a chunk size of 1 or more");
  }

  return Array.from({ length: Math.ceil(array.length / size) }, (_, index) =>
    array.slice(index * size, (index + 1) * size),
  );
}

function contains(values: SimStatesIntrinsicValues): JSONValue {
  const wanted = values.take(2).value(1);

  return values.array(0).some((item) => isDeepStrictEqual(item, wanted));
}

/**
 * `States.ArrayRange`, whose last element is included where a step lands on
 * it.
 */
function range(values: SimStatesIntrinsicValues): JSONValue {
  const first = values.take(3).integer(0);
  const last = values.integer(1);
  const step = values.integer(2);

  if (step === 0) {
    values.fail("needs a step other than 0");
  }

  const length = Math.max(0, Math.floor((last - first) / step) + 1);

  if (length > maximumRangeLength) {
    values.fail(
      `makes ${String(length)} elements. It can make up to ${String(
        maximumRangeLength,
      )}`,
    );
  }

  return Array.from({ length }, (_, index) => first + index * step);
}

function getItem(values: SimStatesIntrinsicValues): JSONValue {
  const array = values.take(2).array(0);
  const index = values.integer(1);
  const item = index < 0 ? undefined : array.at(index);

  return (
    item ??
    (item === null
      ? null
      : values.fail(
          `reads index ${String(index)} of an array holding ${String(
            array.length,
          )}`,
        ))
  );
}

function unique(values: SimStatesIntrinsicValues): JSONValue {
  const array = values.take(1).array(0);

  return array.filter(
    (item, index) =>
      array.findIndex((other) => isDeepStrictEqual(other, item)) === index,
  );
}
