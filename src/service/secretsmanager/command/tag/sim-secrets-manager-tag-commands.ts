import {
  simIamRequestTagConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import { simSecretsManagerTagsWith } from "../../secret/sim-secrets-manager-secret-tags.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import {
  type SimSecretsManagerSecretAccess,
  simSecretsManagerRequestedSecret,
} from "../sim-secrets-manager-requested-secret.js";
import type {
  SimTagSecretCommand,
  SimTagSecretCommandOutput,
  SimUntagSecretCommand,
} from "./tag.command.js";

/**
 * The commands that change a secret's tags.
 */
export class SimSecretsManagerTagCommands {
  private readonly access: SimSecretsManagerSecretAccess;

  constructor(access: SimSecretsManagerSecretAccess) {
    this.access = access;
  }

  /**
   * Add tags to a secret, replacing the value of any key it already has.
   */
  tag(
    command: SimTagSecretCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimTagSecretCommandOutput {
    const { SecretId: secretId, Tags: tags } = command.input;

    if (tags === undefined) {
      throw new SimSecretsManagerInvalidParameterException("Tags is required");
    }

    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "TagResource",
      secretId,
      options,
      simIamRequestTagConditions(tags),
    );

    secret.tags = simSecretsManagerTagsWith(secret.tags, tags);

    return { $metadata: {} };
  }

  /**
   * Take tags off a secret. A key the secret does not have is passed over.
   */
  untag(
    command: SimUntagSecretCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimTagSecretCommandOutput {
    const { SecretId: secretId, TagKeys: keys } = command.input;

    if (keys === undefined) {
      throw new SimSecretsManagerInvalidParameterException(
        "TagKeys is required",
      );
    }

    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "UntagResource",
      secretId,
      options,
      simIamTagKeyConditions(keys),
    );

    secret.tags = secret.tags.filter((tag) => !keys.includes(tag.Key ?? ""));

    return { $metadata: {} };
  }
}
