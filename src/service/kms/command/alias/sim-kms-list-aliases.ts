import type { SimKmsKeyScope } from "../key/sim-kms-key-by-id.js";
import { SimKmsPage } from "../sim-kms-page.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import type {
  SimListAliasesCommand,
  SimListAliasesCommandOutput,
} from "./alias.command.js";

const pageSize = { byDefault: 50, most: 100 };

/**
 * The ListAliases command of one simulated KMS scope.
 */
export class SimKmsListAliases {
  constructor(private readonly scope: SimKmsKeyScope) {}

  /**
   * List aliases, optionally narrowed to one key's.
   */
  handle(
    { input }: SimListAliasesCommand,
    options?: SimKmsRequestOptions,
  ): SimListAliasesCommandOutput {
    const { authorizer, keys } = this.scope;
    authorizer.authorizeAccount("kms:ListAliases", options);

    const keyId = input?.KeyId;
    const page = new SimKmsPage(
      keys.aliasesFor(
        keyId === undefined ? undefined : keys.require(keyId).keyId,
      ),
      input,
      pageSize,
    );

    return {
      $metadata: {},
      Aliases: page.items.map((alias) => ({
        AliasName: alias.aliasName,
        AliasArn: alias.arn,
        TargetKeyId: alias.targetKeyId,
      })),
      ...page.continuation,
    };
  }
}
