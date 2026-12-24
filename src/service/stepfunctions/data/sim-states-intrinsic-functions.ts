import type { JSONValue } from "../../../util/type-guard/json.js";
import { simStatesArrayIntrinsics } from "./sim-states-array-intrinsics.js";
import { simStatesEncodingIntrinsics } from "./sim-states-encoding-intrinsics.js";
import type { SimStatesIntrinsicFunction } from "./sim-states-intrinsic-function.type.js";
import type { SimStatesIntrinsicValues } from "./sim-states-intrinsic-values.js";
import { simStatesJsonIntrinsics } from "./sim-states-json-intrinsics.js";
import { simStatesValueIntrinsics } from "./sim-states-value-intrinsics.js";

/**
 * The intrinsic functions Amazon States Language defines.
 */
export const simStatesIntrinsics: ReadonlyMap<
  string,
  SimStatesIntrinsicFunction
> = new Map<string, SimStatesIntrinsicFunction>([
  ["States.Format", format],
  ...simStatesArrayIntrinsics,
  ...simStatesEncodingIntrinsics,
  ...simStatesJsonIntrinsics,
  ...simStatesValueIntrinsics,
]);

/**
 * `States.Format`, which fills each {} placeholder from the arguments in order.
 */
function format(values: SimStatesIntrinsicValues): JSONValue {
  const template = values.string(0);
  const fillers = values.all().slice(1).values();
  let placeholders = 0;
  const formatted = template.replaceAll(/\\[{}]|\{}/g, (token) => {
    if (token.startsWith("\\")) {
      return token.slice(1);
    }

    placeholders++;
    const filler = fillers.next().value;

    return typeof filler === "string" ? filler : JSON.stringify(filler);
  });

  if (placeholders !== values.count - 1) {
    values.fail(
      `has ${String(values.count - 1)} values for ` +
        `${String(placeholders)} placeholders`,
    );
  }

  return formatted;
}
