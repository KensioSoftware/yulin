import {
  SimKmsNotFoundException,
  SimKmsValidationException,
} from "../../error/sim-kms.error.js";
import {
  type SimKmsAlias,
  SimKmsAliasName,
  simKmsAwsAliasPrefix,
} from "../../key/sim-kms-alias.js";
import type { SimKmsKeyStore } from "../../key/sim-kms-key-store.js";

/**
 * Reads the alias a request names.
 */
export class SimKmsAliasRequest {
  private readonly aliasName = new SimKmsAliasName();

  constructor(private readonly keys: SimKmsKeyStore) {}

  /**
   * The name of an alias to make.
   */
  requireNew(aliasName: string | undefined): string {
    const name = this.requireName(aliasName);
    this.aliasName.validateCustomerAlias(name);

    return name;
  }

  /**
   * An alias that exists and that a customer can change.
   *
   * An alias reserved for an AWS managed key is refused, as real KMS lets no
   * customer retarget or delete one.
   */
  requireExisting(aliasName: string | undefined): SimKmsAlias {
    const name = this.requireName(aliasName);

    if (name.startsWith(simKmsAwsAliasPrefix)) {
      throw new SimKmsValidationException(
        `Alias '${name}' is reserved for AWS managed keys`,
      );
    }

    const alias = this.keys.findAlias(name);

    if (alias === undefined) {
      throw new SimKmsNotFoundException(`Alias '${name}' does not exist`);
    }

    return alias;
  }

  private requireName(aliasName: string | undefined): string {
    if (aliasName === undefined) {
      throw new SimKmsValidationException("AliasName is required");
    }

    return aliasName;
  }
}
