import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimSecretsManager } from "../sim-secrets-manager.js";

/**
 * The Secrets Manager holding a secret another Account owns, and the caller to
 * ask it as.
 */
export interface SimSecretsManagerSecretOwner {
  readonly secretsManager: SimSecretsManager;
  readonly caller: SimAwsCaller;
}

/**
 * Finds the owner of the secret a Command names.
 */
export interface SimSecretsManagerSecretOwners {
  /**
   * The owner, or undefined for a Command the caller's own Secrets Manager
   * answers.
   */
  ownerFor(
    command: object,
    caller: SimAwsCaller | undefined,
  ): SimSecretsManagerSecretOwner | undefined;
}

/**
 * The owners a standalone SimSecretsManager can reach, which are none.
 */
export class SimSecretsManagerNoOtherOwners implements SimSecretsManagerSecretOwners {
  /**
   * There is no other Account to look in.
   */
  ownerFor(): undefined {
    // Every Command is the caller's own Secrets Manager's to answer.
  }
}
