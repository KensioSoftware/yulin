import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimKmsKey } from "../../key/sim-kms-key.js";
import type { SimKmsKeyStore } from "../../key/sim-kms-key-store.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type { SimKmsAuthorizer } from "./sim-kms-authorizer.js";

export interface SimKmsKeyAccessProperties {
  readonly keys: SimKmsKeyStore;
  readonly authorizer: SimKmsAuthorizer;
}

/**
 * How a request that uses a key reaches it.
 *
 * The KeyId is resolved and the caller authorized in one step, because the
 * KeyId is itself something a policy can be written against: naming the key by
 * an alias supplies `kms:RequestAlias`.
 */
export class SimKmsKeyAccess {
  public readonly keys: SimKmsKeyStore;
  private readonly authorizer: SimKmsAuthorizer;

  constructor(properties: SimKmsKeyAccessProperties) {
    this.keys = properties.keys;
    this.authorizer = properties.authorizer;
  }

  /**
   * Resolve the key a request names, and authorize an action on it.
   */
  named(
    action: string,
    keyId: string | undefined,
    options: SimKmsRequestOptions | undefined,
    conditions: SimIamConditions = {},
  ): SimKmsKey {
    const key = this.keys.require(keyId);
    const aliasName = this.keys.aliasNameIn(keyId);

    this.authorize(action, key, options, {
      ...conditions,
      ...(aliasName !== undefined && { "kms:RequestAlias": aliasName }),
    });

    return key;
  }

  /**
   * Authorize an action on a key a request reached some other way, such as
   * through a ciphertext naming it.
   */
  authorize(
    action: string,
    key: SimKmsKey,
    options: SimKmsRequestOptions | undefined,
    conditions: SimIamConditions,
  ): void {
    this.authorizer.authorizeKey(action, key, {
      ...options,
      requestConditions: { ...options?.requestConditions, ...conditions },
    });
  }
}
