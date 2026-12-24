import { jsonParse } from "../../../../util/type-guard/json.js";
import type { SimIamPolicyDocument } from "../../../iam/policy/sim-iam-policy.js";
import { SimIamPolicyDocumentValidator } from "../../../iam/validate/sim-iam-policy-document-validator.js";
import { requireSimIamResourcePolicyPrincipal } from "../../../iam/validate/sim-iam-resource-policy-principal.js";
import { simEventBusPolicyStatements } from "../../bus/sim-event-bus-policy.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";

const policyValidator: SimIamPolicyDocumentValidator =
  new SimIamPolicyDocumentValidator();

/**
 * Read a whole policy, refusing a document a bus would not take.
 *
 * Every statement of a resource policy says who it is about.
 */
export function simEventBridgePolicyDocument(
  policy: string,
): SimIamPolicyDocument {
  try {
    policyValidator.validateRequired(policy);

    const document = jsonParse(policy);

    for (const statement of simEventBusPolicyStatements(document)) {
      requireSimIamResourcePolicyPrincipal(statement);
    }

    return document;
  } catch (error) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Policy Reason: ${String(error)}`,
    );
  }
}
