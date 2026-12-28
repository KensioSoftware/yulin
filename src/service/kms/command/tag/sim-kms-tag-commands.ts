import { simIamTagKeyConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimKmsRequestOptions } from "../sim-kms-request-options.js";
import { simKmsRequestTags } from "./sim-kms-request-tags.js";
import {
  simKmsChangeableKey,
  simKmsKeyById,
  type SimKmsKeyScope,
} from "../key/sim-kms-key-by-id.js";
import { SimKmsPage } from "../sim-kms-page.js";
import type {
  SimKmsTagResourceCommand,
  SimKmsTagResourceCommandOutput,
  SimKmsUntagResourceCommand,
  SimKmsUntagResourceCommandOutput,
  SimListResourceTagsCommand,
  SimListResourceTagsCommandOutput,
} from "./tag.command.js";

/**
 * A key holds at most 50 tags, and a page takes them all.
 */
const pageSize = { byDefault: 50, most: 50 };

/**
 * The commands that tag a key, take tags off it and list them.
 *
 * A request names the key by its ID or ARN. An alias is refused, since the
 * tag commands take neither form of it. A key pending deletion keeps its tags
 * and can still list them, and tagging or untagging it is refused. An AWS
 * managed key's policy grants no tagging, so tagging one is refused as access
 * denied.
 */
export class SimKmsTagCommands {
  private readonly scope: SimKmsKeyScope;

  constructor(scope: SimKmsKeyScope) {
    this.scope = scope;
  }

  /**
   * Add tags to a key, replacing the value of any key it holds.
   */
  tagResource(
    command: SimKmsTagResourceCommand,
    options?: SimKmsRequestOptions,
  ): SimKmsTagResourceCommandOutput {
    const request = simKmsRequestTags(command.input.Tags, options);

    simKmsChangeableKey(
      this.scope,
      "kms:TagResource",
      command.input.KeyId,
      request.options,
    ).tags.apply(request.tags);

    return { $metadata: {} };
  }

  /**
   * Take the keys a request names off a key.
   */
  untagResource(
    command: SimKmsUntagResourceCommand,
    options?: SimKmsRequestOptions,
  ): SimKmsUntagResourceCommandOutput {
    const keys = command.input.TagKeys ?? [];

    simKmsChangeableKey(this.scope, "kms:UntagResource", command.input.KeyId, {
      ...options,
      requestConditions: simIamTagKeyConditions(keys),
    }).tags.remove(keys);

    return { $metadata: {} };
  }

  /**
   * The tags a key holds, a page at a time.
   */
  listResourceTags(
    command: SimListResourceTagsCommand,
    options?: SimKmsRequestOptions,
  ): SimListResourceTagsCommandOutput {
    const key = simKmsKeyById(
      this.scope,
      "kms:ListResourceTags",
      command.input.KeyId,
      options,
    );

    const page = new SimKmsPage(key.tags.list(), command.input, pageSize);

    return {
      $metadata: {},
      Tags: page.items.map(({ Key, Value }) => ({
        TagKey: Key,
        TagValue: Value,
      })),
      ...page.continuation,
    };
  }
}
