import { randomUUID } from "node:crypto";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerResourceExistsException,
} from "../error/sim-secrets-manager.error.js";
import {
  SimSecretsManagerSecretVersion,
  SimSecretsManagerStagingLabel,
} from "./sim-secrets-manager-secret-version.js";
import type { SimSecretsManagerSecret } from "./sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretValue } from "./sim-secrets-manager-secret-value.js";
import type { SimSecretsManagerValueEncryption } from "./sim-secrets-manager-value-encryption.js";
import type { SimSecretsManagerVersionWrite } from "./sim-secrets-manager-version-write.js";

interface SimSecretsManagerVersionWriterProperties {
  readonly clock: SimClock;
  readonly encryption: SimSecretsManagerValueEncryption;
  readonly changes: SimSecretsManagerValueChanges;
}

/**
 * Something that has to know when a secret's current value has been written.
 */
export interface SimSecretsManagerValueChanges {
  valueChanged(secret: SimSecretsManagerSecret): void;
}

/**
 * Writes a new version of a secret, the way every Secrets Manager write does.
 *
 * CreateSecret, PutSecretValue and UpdateSecret all end in the same place: a
 * new version carrying the encrypted value, labelled AWSCURRENT unless told
 * otherwise. Keeping that in one collaborator is what stops the three commands
 * drifting apart on staging labels, on request-token idempotency or on which
 * key the value is encrypted under.
 */
export class SimSecretsManagerVersionWriter {
  private readonly clock: SimClock;
  private readonly encryption: SimSecretsManagerValueEncryption;
  private readonly changes: SimSecretsManagerValueChanges;

  constructor(properties: SimSecretsManagerVersionWriterProperties) {
    this.clock = properties.clock;
    this.encryption = properties.encryption;
    this.changes = properties.changes;
  }

  /**
   * Write a value as a new version of a secret.
   *
   * A ClientRequestToken becomes the version id, as it does on real AWS. A
   * repeat of the same token with the same value is ignored, which is what
   * makes a retried write safe; the same token with a different value is
   * refused, because a version's value never changes once written.
   *
   * The value is encrypted before anything is stored, so a write refused for
   * a key the caller may not use leaves no version behind.
   *
   * A version a rotation created without a value takes the value of the first
   * write carrying its id.
   */
  async write(
    request: SimSecretsManagerVersionWrite,
  ): Promise<SimSecretsManagerSecretVersion> {
    const { secret, value, input, keyId, caller } = request;
    const versionId = input.ClientRequestToken ?? randomUUID();
    const existing = secret.versions.byId(versionId);

    if (existing?.value !== undefined) {
      return this.repeatedWrite(existing, value);
    }

    const stages = this.stages(secret, input.VersionStages);
    const encrypted = {
      value: await this.encryption.encrypt(
        { secretArn: secret.arn.value, versionId },
        value,
        keyId,
        caller,
      ),
      kmsKeyId: keyId,
      encryptedVersionId: versionId,
    };
    const changed = this.clock.now();
    const version =
      existing ??
      new SimSecretsManagerSecretVersion({ versionId, createdDate: changed });

    version.setContent(encrypted);
    secret.versions.add(version, stages);
    secret.lastChangedDate = changed;

    if (version.hasStage(SimSecretsManagerStagingLabel.Current)) {
      this.changes.valueChanged(secret);
    }

    return version;
  }

  /**
   * Resolve the staging labels a new version is written with.
   *
   * The first version of a secret is always current, whatever labels the
   * request names.
   */
  private stages(
    secret: SimSecretsManagerSecret,
    requested: readonly string[] | undefined,
  ): readonly string[] {
    if (requested === undefined) {
      return [SimSecretsManagerStagingLabel.Current];
    }

    if (requested.length === 0) {
      throw new SimSecretsManagerInvalidParameterException(
        "VersionStages must name at least one staging label",
      );
    }

    return secret.versions.current === undefined
      ? [...new Set([...requested, SimSecretsManagerStagingLabel.Current])]
      : requested;
  }

  private repeatedWrite(
    existing: SimSecretsManagerSecretVersion,
    value: SimSecretsManagerSecretValue,
  ): SimSecretsManagerSecretVersion {
    if (existing.value?.holds(value) === true) {
      return existing;
    }

    throw new SimSecretsManagerResourceExistsException(
      `Version ${existing.versionId} already exists with a different value. ` +
        `A secret version cannot be modified once written.`,
    );
  }
}
