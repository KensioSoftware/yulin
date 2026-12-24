import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { simSecretsManagerAccessDay } from "../../secret/sim-secrets-manager-access-day.js";
import type { SimSecretsManagerSecretStore } from "../../secret/sim-secrets-manager-secret-store.js";
import type { SimSecretsManagerValueEncryption } from "../../secret/sim-secrets-manager-value-encryption.js";
import { SimSecretsManagerVersionSelector } from "../../secret/sim-secrets-manager-version-selector.js";
import type { SimSecretsManagerAuthorizer } from "../authorize/sim-secrets-manager-authorizer.js";
import { simSecretsManagerConditions } from "../authorize/sim-secrets-manager-conditions.js";
import type {
  SimGetSecretValueCommandInput,
  SimSecretsManagerSecretValueEntry,
} from "./value.command.js";

interface SimSecretsManagerValueReaderProperties {
  readonly secrets: SimSecretsManagerSecretStore;
  readonly encryption: SimSecretsManagerValueEncryption;
  readonly authorizer: SimSecretsManagerAuthorizer;
  readonly clock: SimClock;
}

/**
 * Reads one secret's value as a caller.
 *
 * GetSecretValue reads one secret this way, and BatchGetSecretValue reads each
 * of its secrets this way. Both need `secretsmanager:GetSecretValue` on every
 * secret they read.
 */
export class SimSecretsManagerValueReader {
  private readonly secrets: SimSecretsManagerSecretStore;
  private readonly encryption: SimSecretsManagerValueEncryption;
  private readonly authorizer: SimSecretsManagerAuthorizer;
  private readonly clock: SimClock;
  private readonly versionSelector = new SimSecretsManagerVersionSelector();

  constructor(properties: SimSecretsManagerValueReaderProperties) {
    this.secrets = properties.secrets;
    this.encryption = properties.encryption;
    this.authorizer = properties.authorizer;
    this.clock = properties.clock;
  }

  /**
   * Read the version a request names, defaulting to AWSCURRENT.
   */
  async read(
    input: SimGetSecretValueCommandInput,
    caller: SimAwsCaller | undefined,
  ): Promise<SimSecretsManagerSecretValueEntry> {
    const secret = this.secrets.require(input.SecretId);

    this.authorizer.authorizeSecret(
      "secretsmanager:GetSecretValue",
      secret,
      caller,
      simSecretsManagerConditions({
        "secretsmanager:VersionId": input.VersionId,
        "secretsmanager:VersionStage": input.VersionStage,
      }),
    );
    secret.requireNotScheduledForDeletion();

    const { version, content } = this.versionSelector.select(secret, input);
    const value = await this.encryption.decrypt(
      {
        secretArn: secret.arn.value,
        versionId: content.encryptedVersionId,
      },
      content.value,
      caller,
    );

    const day = simSecretsManagerAccessDay(this.clock.now());
    secret.lastAccessedDate = day;
    version.lastAccessedDate = day;

    return {
      ARN: secret.arn.value,
      Name: secret.name,
      VersionId: version.versionId,
      SecretString: value.secretString,
      SecretBinary: value.secretBinary,
      VersionStages: version.stages,
      CreatedDate: version.createdDate,
    };
  }
}
