import { isRecord } from "../../../../util/type-guard/record.js";
import {
  SimSsmIncompatiblePolicyException,
  SimSsmPoliciesLimitExceededException,
} from "../../error/sim-ssm-policy.error.js";
import { SimSsmValidationException } from "../../error/sim-ssm.error.js";
import type { SimSsmParameterPolicy } from "./sim-ssm-parameter-policy.js";
import { simSsmParameterPolicyFrom } from "./sim-ssm-parameter-policy-reading.js";

const maxPolicies = 10;
const maxPoliciesLength = 4096;

/**
 * Read the policies a write names, as the JSON array PutParameter takes.
 *
 * An empty policy, `[{}]`, takes every policy off the parameter.
 */
export function simSsmParameterPoliciesFrom(
  json: string,
): readonly SimSsmParameterPolicy[] {
  const policies = policyObjects(json)
    .filter((policy) => Object.keys(policy).length > 0)
    .map((policy) => simSsmParameterPolicyFrom(policy));

  if (policies.length > maxPolicies) {
    throw new SimSsmPoliciesLimitExceededException(
      `You specified more than the maximum number of allowed policies for ` +
        `the parameter. The maximum is ${String(maxPolicies)}.`,
    );
  }

  if (policies.filter((policy) => policy.type === "Expiration").length > 1) {
    throw new SimSsmIncompatiblePolicyException(
      "There is a conflict in the policies specified for this parameter. " +
        "You can't specify two Expiration policies for a parameter.",
    );
  }

  return policies;
}

function policyObjects(json: string): readonly Record<string, unknown>[] {
  const parsed: unknown = parsedJson(json);

  if (json.length > maxPoliciesLength || !isRecordList(parsed)) {
    throw new SimSsmValidationException(
      `Policies must be a JSON array of policy objects in at most ` +
        `${String(maxPoliciesLength)} characters`,
    );
  }

  return parsed;
}

function isRecordList(
  value: unknown,
): value is readonly Record<string, unknown>[] {
  return Array.isArray(value) && value.every((item) => isRecord(item));
}

function parsedJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
