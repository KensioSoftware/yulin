import type { JSONValue } from "../../../util/type-guard/json.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";

/**
 * What one intrinsic does with its resolved arguments.
 */
export type SimStatesIntrinsicFunction = (
  values: SimStatesIntrinsicValues,
) => JSONValue;
