import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimSecretsManagerResourcePolicy } from "../../secret/sim-secrets-manager-resource-policy.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import { authorizeSecretsManagerRequest } from "./sim-secrets-manager-request-authorization.js";
import {
  simSecretsManagerResourcePolicies,
  simSecretsManagerSecretConditions,
} from "./sim-secrets-manager-secret-access.js";

/**
 * The resource an operation with no particular secret authorizes against.
 *
 * Real Secrets Manager gives ListSecrets, BatchGetSecretValue and
 * GetRandomPassword no resource-level permissions. A policy allowing one has
 * to use a resource of `*`. Authorizing against `*`
 * here is what makes a policy naming individual secret ARNs fail the same way
 * it would on real AWS.
 */
const anyResource = "*";

interface SimSecretsManagerAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

/**
 * Applies simulated IAM authorization to Secrets Manager requests.
 *
 * Every operation authorizes the IAM action real Secrets Manager names for it,
 * against the secret's full ARN. That ARN carries the six random characters
 * Secrets Manager appends, so a policy written against the bare name reaches
 * nothing, exactly as on real AWS.
 */
export class SimSecretsManagerAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;

  constructor(properties: SimSecretsManagerAuthorizerProperties) {
    this.iam = properties.iam;
  }

  /**
   * Ensure the caller may perform an action on one secret.
   *
   * The secret's resource policy is part of the decision. A request's own
   * condition values, such as the tags it sets, come in as conditions.
   */
  authorizeSecret(
    action: string,
    secret: SimSecretsManagerSecret,
    caller?: SimAwsCaller,
    conditions?: SimIamConditions,
  ): void {
    authorizeSecretsManagerRequest(this.iam, {
      action,
      resource: secret.arn.value,
      caller,
      conditionContext: {
        ...simSecretsManagerSecretConditions(secret),
        ...conditions,
      },
      resourcePolicies: simSecretsManagerResourcePolicies(secret),
    });
  }

  /**
   * Whether the caller could still replace a secret's resource policy with
   * another policy attached in its place.
   */
  keepsPolicyAccess(
    secret: SimSecretsManagerSecret,
    policy: SimSecretsManagerResourcePolicy,
    caller?: SimAwsCaller,
  ): boolean {
    return this.iam.authorize({
      action: "secretsmanager:PutResourcePolicy",
      resource: secret.arn.value,
      caller,
      conditionContext: simSecretsManagerSecretConditions(secret),
      resourcePolicies: simSecretsManagerResourcePolicies(secret, policy),
    }).isAllowed;
  }

  /**
   * Ensure the caller may take every action creating a secret needs.
   *
   * The secret has no resource policy yet, and real Secrets Manager supplies
   * no secretsmanager:SecretId for it.
   */
  authorizeNewSecret(
    actions: readonly string[],
    secret: SimSecretsManagerSecret,
    caller: SimAwsCaller | undefined,
    conditionContext: SimIamConditions,
  ): void {
    for (const action of actions) {
      authorizeSecretsManagerRequest(this.iam, {
        action,
        resource: secret.arn.value,
        caller,
        conditionContext,
      });
    }
  }

  /**
   * Ensure the caller may perform an action that names no particular secret.
   */
  authorizeAny(action: string, caller?: SimAwsCaller): void {
    authorizeSecretsManagerRequest(this.iam, {
      action,
      resource: anyResource,
      caller,
    });
  }

  /**
   * Ensure the caller may invoke the function it asks to rotate a secret.
   */
  authorizeRotationFunction(functionArn: string, caller?: SimAwsCaller): void {
    authorizeSecretsManagerRequest(this.iam, {
      action: "lambda:InvokeFunction",
      resource: functionArn,
      caller,
    });
  }
}
