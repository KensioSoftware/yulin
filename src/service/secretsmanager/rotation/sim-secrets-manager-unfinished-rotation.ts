import { SimSecretsManagerInvalidRequestException } from "../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import {
  SimSecretsManagerSecretVersion,
  SimSecretsManagerStagingLabel,
} from "../secret/sim-secrets-manager-secret-version.js";

const { Current, Pending } = SimSecretsManagerStagingLabel;

/**
 * The version of a rotation that has yet to finish.
 *
 * AWSPENDING on a version that is not current is how Secrets Manager
 * recognises one. That covers a rotation that failed.
 */
export function simSecretsManagerUnfinishedVersion(
  secret: SimSecretsManagerSecret,
): SimSecretsManagerSecretVersion | undefined {
  const pending = secret.versions.byStage(Pending);

  return pending?.hasStage(Current) === true ? undefined : pending;
}

/**
 * Refuse to start a rotation while an earlier one is unfinished.
 */
export function requireNoUnfinishedRotation(
  secret: SimSecretsManagerSecret,
): void {
  if (simSecretsManagerUnfinishedVersion(secret) !== undefined) {
    throw new SimSecretsManagerInvalidRequestException(
      "A previous rotation isn't complete. That rotation will be reattempted.",
    );
  }
}

/**
 * Add the version a rotation is making. It has a label and no value.
 */
export function simSecretsManagerPendingVersion(
  secret: SimSecretsManagerSecret,
  versionId: string,
  createdDate: Date,
): SimSecretsManagerSecretVersion {
  const version = new SimSecretsManagerSecretVersion({
    versionId,
    createdDate,
  });

  secret.versions.add(version, [Pending]);

  return version;
}
