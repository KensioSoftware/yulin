import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { simSecretsManagerConditions } from "../authorize/sim-secrets-manager-conditions.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import { SimSecretsManagerPage } from "../sim-secrets-manager-page.js";
import {
  type SimSecretsManagerSecretAccess,
  simSecretsManagerRequestedSecret,
  simSecretsManagerSecretIdentity,
} from "../sim-secrets-manager-requested-secret.js";
import { simSecretsManagerMoveStage } from "./sim-secrets-manager-stage-move.js";
import { simSecretsManagerListedVersions } from "./sim-secrets-manager-listed-versions.js";
import type {
  SimListSecretVersionIdsCommand,
  SimListSecretVersionIdsCommandOutput,
  SimUpdateSecretVersionStageCommand,
  SimUpdateSecretVersionStageCommandOutput,
} from "./version.command.js";

/**
 * How Secrets Manager names the `aws/secretsmanager` key in a version listing.
 */
const defaultKeyName = "DefaultEncryptionKey";

interface SimSecretsManagerVersionCommandsProperties extends SimSecretsManagerSecretAccess {
  readonly clock: SimClock;
}

/**
 * The commands that list a secret's versions and move the staging labels
 * between them.
 */
export class SimSecretsManagerVersionCommands {
  private readonly access: SimSecretsManagerSecretAccess;
  private readonly clock: SimClock;

  constructor(properties: SimSecretsManagerVersionCommandsProperties) {
    this.access = properties;
    this.clock = properties.clock;
  }

  /**
   * Move a staging label, attach it or take it off.
   *
   * The last step of a rotation moves AWSCURRENT this way.
   */
  updateStage(
    command: SimUpdateSecretVersionStageCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimUpdateSecretVersionStageCommandOutput {
    const { input } = command;
    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "UpdateSecretVersionStage",
      input.SecretId,
      options,
      simSecretsManagerConditions({
        "secretsmanager:VersionStage": input.VersionStage,
      }),
    );
    simSecretsManagerMoveStage(secret, input);
    secret.lastChangedDate = this.clock.now();

    return simSecretsManagerSecretIdentity(secret);
  }

  /**
   * List a secret's versions, oldest first.
   *
   * A version with no staging label is deprecated and is listed only when the
   * request asks for it. A version a rotation has yet to give a value is left
   * out.
   */
  list(
    command: SimListSecretVersionIdsCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimListSecretVersionIdsCommandOutput {
    const { input } = command;
    const secret = this.access.secrets.require(input.SecretId);

    this.access.authorizer.authorizeSecret(
      "secretsmanager:ListSecretVersionIds",
      secret,
      options?.caller,
    );

    const page = new SimSecretsManagerPage(
      simSecretsManagerListedVersions(secret, input.IncludeDeprecated),
      input,
    );

    return {
      ...simSecretsManagerSecretIdentity(secret),
      Versions: page.items.map((version) => ({
        VersionId: version.versionId,
        VersionStages: version.stages,
        CreatedDate: version.createdDate,
        LastAccessedDate: version.lastAccessedDate,
        KmsKeyIds: [version.content?.kmsKeyId ?? defaultKeyName],
      })),
      NextToken: page.nextToken,
    };
  }
}
