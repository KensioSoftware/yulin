import { SimSecretsManagerResourcePolicy } from "../../secret/sim-secrets-manager-resource-policy.js";
import { simSecretsManagerConditions } from "../authorize/sim-secrets-manager-conditions.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import {
  type SimSecretsManagerSecretAccess,
  simSecretsManagerRequestedSecret,
  simSecretsManagerSecretIdentity,
} from "../sim-secrets-manager-requested-secret.js";
import type {
  SimGetSecretPolicyCommandOutput,
  SimPutSecretPolicyCommand,
  SimSecretPolicyCommand,
  SimSecretPolicyCommandOutput,
  SimValidateSecretPolicyCommand,
  SimValidateSecretPolicyCommandOutput,
} from "./policy.command.js";
import {
  authorizeSecretsManagerPolicyValidation,
  simSecretsManagerPolicyValidationErrors,
} from "./sim-secrets-manager-policy-validation.js";

/**
 * The commands that manage a secret's resource policy.
 */
export class SimSecretsManagerPolicyCommands {
  private readonly access: SimSecretsManagerSecretAccess;

  constructor(access: SimSecretsManagerSecretAccess) {
    this.access = access;
  }

  /**
   * Attach a resource policy to a secret, replacing the one it has.
   */
  put(
    command: SimPutSecretPolicyCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimSecretPolicyCommandOutput {
    const { input } = command;
    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "PutResourcePolicy",
      input.SecretId,
      options,
      simSecretsManagerConditions({
        "secretsmanager:BlockPublicPolicy": input.BlockPublicPolicy,
      }),
    );
    const policy = new SimSecretsManagerResourcePolicy(input.ResourcePolicy);

    if (input.BlockPublicPolicy === true) {
      policy.requireNotPublic();
    }

    secret.resourcePolicy = policy;

    return simSecretsManagerSecretIdentity(secret);
  }

  /**
   * Report a secret's resource policy, in the string it was attached with.
   */
  get(
    command: SimSecretPolicyCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimGetSecretPolicyCommandOutput {
    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "GetResourcePolicy",
      command.input.SecretId,
      options,
    );

    return {
      ...simSecretsManagerSecretIdentity(secret),
      ResourcePolicy: secret.resourcePolicy?.value,
    };
  }

  /**
   * Take the resource policy off a secret.
   */
  delete(
    command: SimSecretPolicyCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimSecretPolicyCommandOutput {
    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "DeleteResourcePolicy",
      command.input.SecretId,
      options,
    );
    secret.resourcePolicy = undefined;

    return simSecretsManagerSecretIdentity(secret);
  }

  /**
   * Check a resource policy without attaching it.
   *
   * The caller needs both `secretsmanager:ValidateResourcePolicy` and
   * `secretsmanager:PutResourcePolicy`. A request naming no secret authorizes
   * against `*`.
   */
  validate(
    command: SimValidateSecretPolicyCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimValidateSecretPolicyCommandOutput {
    const { input } = command;
    const caller = options?.caller;

    authorizeSecretsManagerPolicyValidation(
      this.access,
      input.SecretId,
      caller,
    );

    const errors = simSecretsManagerPolicyValidationErrors(
      this.access,
      input,
      caller,
    );

    return {
      $metadata: {},
      PolicyValidationPassed: errors.length === 0,
      ValidationErrors: errors,
    };
  }
}
