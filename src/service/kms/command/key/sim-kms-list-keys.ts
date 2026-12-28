import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type { SimKmsKeyStore } from "../../key/sim-kms-key-store.js";
import type { SimKmsAuthorizer } from "../authorize/sim-kms-authorizer.js";
import type {
  SimListKeysCommand,
  SimListKeysCommandOutput,
} from "./key.command.js";
import { SimKmsPage } from "../sim-kms-page.js";

const pageSize = { byDefault: 100, most: 1000 };

interface SimKmsListKeysProperties {
  readonly keys: SimKmsKeyStore;
  readonly authorizer: SimKmsAuthorizer;
}

/**
 * The ListKeys command of one simulated KMS scope.
 *
 * Real KMS gives kms:ListKeys no resource-level permissions, so the listing is
 * authorized once rather than per key. It therefore reports keys the caller
 * may not be allowed to use, which is what real KMS does too.
 */
export class SimKmsListKeys {
  private readonly keys: SimKmsKeyStore;
  private readonly authorizer: SimKmsAuthorizer;

  constructor(properties: SimKmsListKeysProperties) {
    this.keys = properties.keys;
    this.authorizer = properties.authorizer;
  }

  /**
   * List the keys in this scope, a page at a time.
   */
  handle(
    command: SimListKeysCommand,
    options?: SimKmsRequestOptions,
  ): SimListKeysCommandOutput {
    this.authorizer.authorizeAccount("kms:ListKeys", options);

    const page = new SimKmsPage(
      this.keys.keys
        .values()
        .map((key) => ({ KeyId: key.keyId, KeyArn: key.arn }))
        .toArray(),
      command.input,
      pageSize,
    );

    return { $metadata: {}, Keys: page.items, ...page.continuation };
  }
}
