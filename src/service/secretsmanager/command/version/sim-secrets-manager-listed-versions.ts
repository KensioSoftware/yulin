import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretVersion } from "../../secret/sim-secrets-manager-secret-version.js";

/**
 * The versions of a secret that ListSecretVersionIds reports, oldest first.
 *
 * A version with no staging label is deprecated.
 */
export function simSecretsManagerListedVersions(
  secret: SimSecretsManagerSecret,
  includeDeprecated = false,
): readonly SimSecretsManagerSecretVersion[] {
  return secret.versions.all.filter(
    (version) =>
      version.content !== undefined &&
      (version.isLabelled || includeDeprecated),
  );
}
