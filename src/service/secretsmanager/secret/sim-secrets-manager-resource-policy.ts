import { jsonParse } from "../../../util/type-guard/json.js";
import { simIamPolicyDocumentStatements } from "../../iam/policy/sim-iam-pol-document-statements.js";
import type {
  SimIamPolicyDocument,
  SimIamPolicyDocumentStatement,
} from "../../iam/policy/sim-iam-policy.js";
import { SimIamPolicyDocumentValidator } from "../../iam/validate/sim-iam-policy-document-validator.js";
import { requireSimIamResourcePolicyPrincipal } from "../../iam/validate/sim-iam-resource-policy-principal.js";
import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerMalformedPolicyDocumentException,
  SimSecretsManagerPublicPolicyException,
} from "../error/sim-secrets-manager.error.js";

const maximumLength = 20_480;
const policyValidator: SimIamPolicyDocumentValidator =
  new SimIamPolicyDocumentValidator();

function parsedDocument(value: string): SimIamPolicyDocument {
  try {
    policyValidator.validateRequired(value);

    const document = jsonParse(value);

    for (const statement of simIamPolicyDocumentStatements(document)) {
      requireSimIamResourcePolicyPrincipal(statement);
    }

    return document;
  } catch (error) {
    throw new SimSecretsManagerMalformedPolicyDocumentException(
      `This resource policy is malformed: ${(error as Error).message}`,
    );
  }
}

/**
 * Whether a statement names every principal there is.
 */
function admitsEveryone(statement: SimIamPolicyDocumentStatement): boolean {
  const { Principal: principal } = statement;

  if (principal === "*" || statement.NotPrincipal !== undefined) {
    return true;
  }

  return (
    typeof principal === "object" &&
    Object.values(principal).flat().includes("*")
  );
}

/**
 * The resource policy of one simulated secret.
 *
 * Simulated IAM evaluates it along with the caller's identity policies. It is
 * how a secret admits a principal from another Account.
 *
 * The string the policy was set with is kept. GetResourcePolicy reports that
 * string.
 */
export class SimSecretsManagerResourcePolicy {
  public readonly value: string;
  public readonly document: SimIamPolicyDocument;

  constructor(value: string | undefined) {
    if (value === undefined || value === "") {
      throw new SimSecretsManagerInvalidParameterException(
        "ResourcePolicy is required",
      );
    }

    if (value.length > maximumLength) {
      throw new SimSecretsManagerInvalidParameterException(
        `ResourcePolicy is longer than the ${String(maximumLength)} ` +
          `characters Secrets Manager allows`,
      );
    }

    this.value = value;
    this.document = parsedDocument(value);
  }

  /**
   * Whether the policy grants access to every principal without a condition.
   *
   * Real Secrets Manager decides this with automated reasoning, which can
   * also see through a condition too weak to narrow the grant.
   */
  get isPublic(): boolean {
    return simIamPolicyDocumentStatements(this.document).some(
      (statement) =>
        statement.Effect === "Allow" &&
        statement.Condition === undefined &&
        admitsEveryone(statement),
    );
  }

  /**
   * Refuse a policy that is open to anyone.
   */
  requireNotPublic(): void {
    if (this.isPublic) {
      throw new SimSecretsManagerPublicPolicyException(
        "The resource policy grants broad access to the secret, and " +
          "BlockPublicPolicy refuses that",
      );
    }
  }
}
