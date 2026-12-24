import type { JSONValue } from "../../../util/type-guard/json.js";
import { SimStatesDataLimitExceeded } from "../error/sim-step-functions.error.js";

/**
 * The most data Step Functions carries as an input, an output or a result, in
 * bytes of UTF-8 JSON.
 *
 * https://docs.aws.amazon.com/step-functions/latest/dg/service-quotas.html
 */
export const simStatesDataLimitBytes = 262_144;

/**
 * Whether a string of JSON is larger than Step Functions carries.
 */
export function isSimStatesDataOverLimit(json: string): boolean {
  return Buffer.byteLength(json) > simStatesDataLimitBytes;
}

/**
 * Fail a state whose result or output is larger than Step Functions carries.
 */
export function checkSimStatesDataLimit(
  stateName: string,
  value: JSONValue,
): void {
  if (isSimStatesDataOverLimit(JSON.stringify(value))) {
    throw new SimStatesDataLimitExceeded(
      `The state/task '${stateName}' returned a result with a size exceeding ` +
        "the maximum number of bytes service limit.",
    );
  }
}
