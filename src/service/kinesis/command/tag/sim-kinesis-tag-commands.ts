import {
  simIamRequestTagRecordConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimKinesisRequestOptions } from "../sim-kinesis-request-options.js";
import type { SimKinesisStreamAccess } from "../sim-kinesis-stream-access.js";
import type { SimKinesisStreamRef } from "../sim-kinesis-stream-ref.js";
import {
  requiredSimKinesisTagInput,
  requiredSimKinesisTagKeys,
  simKinesisTaggedResource,
  simKinesisTagPage,
} from "./sim-kinesis-tag-inputs.js";
import type {
  SimAddTagsToStreamCommand,
  SimKinesisListTagsForResourceCommand,
  SimKinesisListTagsForResourceCommandOutput,
  SimKinesisTagChangeOutput,
  SimKinesisTagResourceCommand,
  SimKinesisUntagResourceCommand,
  SimListTagsForStreamCommand,
  SimListTagsForStreamCommandOutput,
  SimRemoveTagsFromStreamCommand,
} from "./tag.command.js";

type Tags = Readonly<Record<string, string>> | undefined;

/**
 * The commands that read and change a stream's tags.
 *
 * Kinesis has two sets of them. The older set names a stream and the newer one
 * names a resource by its ARN. Each has IAM actions of its own, and both reach
 * the same tags.
 */
export class SimKinesisTagCommands {
  readonly #access: SimKinesisStreamAccess;

  constructor(access: SimKinesisStreamAccess) {
    this.#access = access;
  }

  /** Add tags to a stream, replacing the value of a key it holds. */
  addTagsToStream(
    { input }: SimAddTagsToStreamCommand,
    options?: SimKinesisRequestOptions,
  ): SimKinesisTagChangeOutput {
    return this.#add("kinesis:AddTagsToStream", input, input.Tags, options);
  }

  /** Take tags off a stream by key. */
  removeTagsFromStream(
    { input }: SimRemoveTagsFromStreamCommand,
    options?: SimKinesisRequestOptions,
  ): SimKinesisTagChangeOutput {
    return this.#remove(
      "kinesis:RemoveTagsFromStream",
      input,
      input.TagKeys,
      options,
    );
  }

  /** List a page of a stream's tags. */
  listTagsForStream(
    { input }: SimListTagsForStreamCommand,
    options?: SimKinesisRequestOptions,
  ): SimListTagsForStreamCommandOutput {
    const stream = this.#access.require(
      "kinesis:ListTagsForStream",
      input,
      options,
    );

    return {
      $metadata: {},
      ...simKinesisTagPage(
        stream.resourceTags.list(),
        input.ExclusiveStartTagKey,
        input.Limit,
      ),
    };
  }

  /** Add tags to the resource an ARN names. */
  tagResource(
    { input }: SimKinesisTagResourceCommand,
    options?: SimKinesisRequestOptions,
  ): SimKinesisTagChangeOutput {
    return this.#add(
      "kinesis:TagResource",
      simKinesisTaggedResource(input.ResourceARN),
      input.Tags,
      options,
    );
  }

  /** Take tags off the resource an ARN names. */
  untagResource(
    { input }: SimKinesisUntagResourceCommand,
    options?: SimKinesisRequestOptions,
  ): SimKinesisTagChangeOutput {
    return this.#remove(
      "kinesis:UntagResource",
      simKinesisTaggedResource(input.ResourceARN),
      input.TagKeys,
      options,
    );
  }

  /** List every tag of the resource an ARN names. */
  listTagsForResource(
    { input }: SimKinesisListTagsForResourceCommand,
    options?: SimKinesisRequestOptions,
  ): SimKinesisListTagsForResourceCommandOutput {
    const stream = this.#access.require(
      "kinesis:ListTagsForResource",
      simKinesisTaggedResource(input.ResourceARN),
      options,
    );

    return { $metadata: {}, Tags: stream.resourceTags.list() };
  }

  #add(
    action: string,
    ref: SimKinesisStreamRef,
    tags: Tags,
    options: SimKinesisRequestOptions | undefined,
  ): SimKinesisTagChangeOutput {
    const conditions = simIamRequestTagRecordConditions(tags);
    const stream = this.#access.require(action, ref, options, conditions);

    stream.resourceTags.apply(requiredSimKinesisTagInput("Tags", tags));

    return { $metadata: {} };
  }

  #remove(
    action: string,
    ref: SimKinesisStreamRef,
    keys: readonly string[] | undefined,
    options: SimKinesisRequestOptions | undefined,
  ): SimKinesisTagChangeOutput {
    const conditions = simIamTagKeyConditions(keys);
    const stream = this.#access.require(action, ref, options, conditions);

    stream.resourceTags.remove(requiredSimKinesisTagKeys(keys));

    return { $metadata: {} };
  }
}
