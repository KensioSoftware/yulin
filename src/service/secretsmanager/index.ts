export {
  SimSecretsManager,
  type SimSecretsManagerRequestOptions,
} from "./sim-secrets-manager.js";
export { SimSecretsManagerSecret } from "./secret/sim-secrets-manager-secret.js";
export type { SimSecretsManagerTag } from "./secret/sim-secrets-manager-secret-tags.js";
export { SimSecretsManagerSecretArn } from "./secret/sim-secrets-manager-secret-arn.js";
export { SimSecretsManagerEncryptedValue } from "./secret/sim-secrets-manager-encrypted-value.js";
export { SimSecretsManagerSecretValue } from "./secret/sim-secrets-manager-secret-value.js";
export {
  SimSecretsManagerSecretVersion,
  type SimSecretsManagerVersionContent,
  SimSecretsManagerStagingLabel,
} from "./secret/sim-secrets-manager-secret-version.js";
export {
  SimSecretsManagerDecryptionFailure,
  SimSecretsManagerEncryptionFailure,
  SimSecretsManagerAccessDeniedException,
  SimSecretsManagerError,
  SimSecretsManagerInvalidNextTokenException,
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerInvalidRequestException,
  SimSecretsManagerLimitExceededException,
  SimSecretsManagerMalformedPolicyDocumentException,
  SimSecretsManagerPublicPolicyException,
  SimSecretsManagerResourceExistsException,
  SimSecretsManagerResourceNotFoundException,
} from "./error/sim-secrets-manager.error.js";
export { SimSecretsManagerResourcePolicy } from "./secret/sim-secrets-manager-resource-policy.js";
export { SimSecretsManagerRotation } from "./rotation/sim-secrets-manager-rotation.js";
export type {
  SimSecretsManagerRotationEvent,
  SimSecretsManagerRotationStep,
} from "./rotation/sim-secrets-manager-rotation-functions.js";
