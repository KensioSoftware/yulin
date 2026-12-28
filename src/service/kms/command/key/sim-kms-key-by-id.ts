import { SimKmsNotFoundException } from "../../error/sim-kms.error.js";
import type { SimKmsKey } from "../../key/sim-kms-key.js";
import type { SimKmsKeyStore } from "../../key/sim-kms-key-store.js";
import type { SimKmsAuthorizer } from "../authorize/sim-kms-authorizer.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

/**
 * Where a command finds its key and authorizes against it.
 */
export interface SimKmsKeyScope {
  readonly keys: SimKmsKeyStore;
  readonly authorizer: SimKmsAuthorizer;
}

/**
 * The key a command names by key ID or key ARN, once the caller is allowed
 * the action on it.
 *
 * The commands that manage a key take neither form of an alias, and are
 * refused one.
 */
export function simKmsKeyById(
  scope: SimKmsKeyScope,
  action: string,
  keyId: string | undefined,
  options: SimKmsRequestOptions | undefined,
): SimKmsKey {
  if (keyId?.includes("alias/") === true) {
    throw new SimKmsNotFoundException(
      `Invalid keyId ${keyId}. This command takes a key ID or key ARN, ` +
        "and an alias names neither.",
    );
  }

  const key = scope.keys.require(keyId);

  scope.authorizer.authorizeKey(action, key, options);

  return key;
}

/**
 * The key a command names in the same way in order to change something about
 * it, which a key pending deletion refuses.
 */
export function simKmsChangeableKey(
  ...request: Parameters<typeof simKmsKeyById>
): SimKmsKey {
  const key = simKmsKeyById(...request);
  key.requireNotPendingDeletion();

  return key;
}
