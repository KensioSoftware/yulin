import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesIntrinsicFunction } from "./sim-states-intrinsic-function.type.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";

/**
 * The intrinsic functions that read, write and merge JSON.
 */
export const simStatesJsonIntrinsics: readonly (readonly [
  string,
  SimStatesIntrinsicFunction,
])[] = [
  ["States.JsonMerge", merge],
  ["States.StringToJson", parse],
  [
    "States.JsonToString",
    (values): JSONValue => JSON.stringify(values.take(1).value(0)),
  ],
];

/**
 * `States.JsonMerge`. Step Functions offers shallow merging alone, and takes
 * `false` as the argument saying so.
 */
function merge(values: SimStatesIntrinsicValues): JSONValue {
  if (values.take(3).value(2) !== false) {
    values.fail("needs false as argument 3");
  }

  return { ...values.object(0), ...values.object(1) };
}

function parse(values: SimStatesIntrinsicValues): JSONValue {
  const text = values.take(1).string(0);

  try {
    return JSON.parse(text) as JSONValue;
  } catch {
    return values.fail("was given a string that is not JSON");
  }
}
