import { SimKmsUnsupportedOperationException } from "../../error/sim-kms.error.js";
import { type SimKmsKey, SimKmsKeyManager } from "../../key/sim-kms-key.js";
import {
  simKmsKeyById,
  type SimKmsKeyScope,
} from "../key/sim-kms-key-by-id.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";

/**
 * The key a rotation command names, once the caller is allowed the action on
 * it and the key is one whose rotation a caller can change.
 */
export function simKmsRotatableKey(
  scope: SimKmsKeyScope,
  action: string,
  keyId: string | undefined,
  options: SimKmsRequestOptions | undefined,
): SimKmsKey {
  const key = simKmsKeyById(scope, action, keyId, options);

  if (key.keyManager === SimKmsKeyManager.Aws) {
    throw new SimKmsUnsupportedOperationException(
      `Key ${key.arn} is an AWS managed key, and AWS decides when it rotates`,
    );
  }

  // Asking for the versions refuses a key whose material cannot rotate.
  key.rotation.versions();
  key.requireUsable();

  return key;
}
