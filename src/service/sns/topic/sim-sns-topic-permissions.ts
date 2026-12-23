import { jsonStringify } from "../../../util/type-guard/json.js";
import type { SimIamPolicyDocument } from "../../iam/policy/sim-iam-policy.js";
import { SimIamLabelledPermissions } from "../../iam/policy/sim-iam-policy-permission.js";
import { simSnsPolicyAttributeName } from "./sim-sns-topic-attribute-names.js";
import type { SimSnsTopic } from "./sim-sns-topic.js";

const defaultPolicyId = "__default_policy_ID";

/**
 * The labelled statements of a topic policy.
 */
export function simSnsTopicPermissions(
  topic: SimSnsTopic,
): SimIamLabelledPermissions {
  return new SimIamLabelledPermissions(
    topic.attributes.policy?.document,
    defaultPolicyId,
  );
}

/**
 * Put a policy back on its topic. A policy with no statements left comes off.
 */
export function setSimSnsTopicPolicy(
  topic: SimSnsTopic,
  policy: SimIamPolicyDocument | undefined,
): void {
  topic.applyAttributes({
    [simSnsPolicyAttributeName]:
      policy === undefined ? "" : jsonStringify(policy),
  });
}
