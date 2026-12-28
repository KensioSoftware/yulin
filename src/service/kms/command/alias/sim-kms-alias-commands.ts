import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { SimKmsInvalidStateException } from "../../error/sim-kms.error.js";
import type { SimKmsKeyStore } from "../../key/sim-kms-key-store.js";
import type { SimKmsAuthorizer } from "../authorize/sim-kms-authorizer.js";
import {
  simKmsKeyById,
  type SimKmsKeyScope,
} from "../key/sim-kms-key-by-id.js";
import type {
  SimCreateAliasCommand,
  SimCreateAliasCommandOutput,
  SimDeleteAliasCommand,
  SimDeleteAliasCommandOutput,
  SimUpdateAliasCommand,
  SimUpdateAliasCommandOutput,
} from "./alias.command.js";
import { SimKmsAliasRequest } from "./sim-kms-alias-request.js";

/**
 * The commands that make, retarget and remove aliases in one simulated KMS
 * scope.
 *
 * Real KMS checks each of these against the alias and against every key it
 * involves. Only the keys are checked here, because a key is what the alias
 * gives access to and it is the half that carries a policy.
 */
export class SimKmsAliasCommands {
  private readonly keys: SimKmsKeyStore;
  private readonly authorizer: SimKmsAuthorizer;
  private readonly aliases: SimKmsAliasRequest;

  constructor(private readonly scope: SimKmsKeyScope) {
    this.keys = scope.keys;
    this.authorizer = scope.authorizer;
    this.aliases = new SimKmsAliasRequest(scope.keys);
  }

  /**
   * Point a new alias at a key.
   */
  create(
    { input }: SimCreateAliasCommand,
    options?: SimKmsRequestOptions,
  ): SimCreateAliasCommandOutput {
    const aliasName = this.aliases.requireNew(input.AliasName);
    const key = simKmsKeyById(
      this.scope,
      "kms:CreateAlias",
      input.TargetKeyId,
      options,
    );
    key.requireNotPendingDeletion();
    this.keys.addAlias(aliasName, key);

    return { $metadata: {} };
  }

  /**
   * Point an alias at another key.
   *
   * The two keys have to do the same job. Real KMS refuses to move an alias
   * between key usages, or between a symmetric key and an asymmetric one.
   */
  update(
    { input }: SimUpdateAliasCommand,
    options?: SimKmsRequestOptions,
  ): SimUpdateAliasCommandOutput {
    const alias = this.aliases.requireExisting(input.AliasName);
    const current = this.keys.require(alias.targetKeyId);
    this.authorizer.authorizeKey("kms:UpdateAlias", current, options);
    const target = simKmsKeyById(
      this.scope,
      "kms:UpdateAlias",
      input.TargetKeyId,
      options,
    );
    target.requireNotPendingDeletion();

    if (!current.keySpec.isSameKindAs(target.keySpec)) {
      throw new SimKmsInvalidStateException(
        `Alias '${alias.aliasName}' cannot move from a ${current.keySpec.name} key to a ${target.keySpec.name} key`,
      );
    }

    alias.targetKeyId = target.keyId;

    return { $metadata: {} };
  }

  /**
   * Remove an alias, leaving the key it pointed at alone.
   */
  delete(
    { input }: SimDeleteAliasCommand,
    options?: SimKmsRequestOptions,
  ): SimDeleteAliasCommandOutput {
    const alias = this.aliases.requireExisting(input.AliasName);
    const key = this.keys.require(alias.targetKeyId);
    this.authorizer.authorizeKey("kms:DeleteAlias", key, options);
    this.keys.removeAlias(alias.aliasName);

    return { $metadata: {} };
  }
}
