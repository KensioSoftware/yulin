import { createHash, randomInt, randomUUID } from "node:crypto";

import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesIntrinsicFunction } from "./sim-states-intrinsic-function.type.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";

const minimumInteger = -2_147_483_648;
const maximumInteger = 2_147_483_647;

/**
 * The widest range Node draws a random integer from.
 */
const widestRange = 2 ** 48;

/**
 * The intrinsic functions that count, split and make values up.
 */
export const simStatesValueIntrinsics: readonly (readonly [
  string,
  SimStatesIntrinsicFunction,
])[] = [
  ["States.MathAdd", add],
  ["States.MathRandom", random],
  ["States.StringSplit", split],
  [
    "States.UUID",
    (values): JSONValue => {
      values.take(0);

      return randomUUID();
    },
  ],
];

function add(values: SimStatesIntrinsicValues): JSONValue {
  values.take(2);

  const numbers = [values.integer(0), values.integer(1)];

  if (
    numbers.some((number) => number < minimumInteger || number > maximumInteger)
  ) {
    values.fail(
      `takes integers from ${String(minimumInteger)} to ${String(
        maximumInteger,
      )}`,
    );
  }

  return values.integer(0) + values.integer(1);
}

/**
 * `States.MathRandom`, which answers the same number every time it is given
 * the same seed.
 */
function random(values: SimStatesIntrinsicValues): JSONValue {
  if (values.count !== 3) {
    values.take(2);
  }

  const start = values.integer(0);
  const end = values.integer(1);

  if (end <= start) {
    values.fail("needs an end greater than its start");
  }

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end - start >= widestRange
  ) {
    values.fail("was given a range too wide to draw from");
  }

  return values.count === 3
    ? start + (seeded(values.integer(2)) % (end - start))
    : randomInt(start, end);
}

function seeded(seed: number): number {
  return createHash("sha256").update(String(seed)).digest().readUIntBE(0, 6);
}

/**
 * `States.StringSplit`, which splits on any of the characters its second
 * argument holds.
 */
function split(values: SimStatesIntrinsicValues): JSONValue {
  const text = values.take(2).string(0);
  const delimiters = new Set(values.string(1));
  const parts = [""];

  for (const character of text) {
    if (delimiters.has(character)) {
      parts.push("");
    } else {
      parts.push(`${parts.pop() ?? ""}${character}`);
    }
  }

  return parts.filter((part) => part !== "");
}
