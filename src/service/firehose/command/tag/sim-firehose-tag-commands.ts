import { simAwsTagPairs } from "../../../aws/tag/sim-aws-resource-tags.js";
import {
  simIamRequestTagConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import { assertSimFirehoseTagKey } from "../../tag/sim-firehose-tags.js";
import type { SimFirehoseDeliveryStreamAccess } from "../sim-firehose-delivery-stream-access.js";
import type { SimFirehoseRequestOptions } from "../sim-firehose-request-options.js";
import {
  requireSomeSimFirehose,
  simFirehoseTagPage,
} from "./sim-firehose-tag-page.js";
import type {
  SimListTagsForDeliveryStreamCommand,
  SimListTagsForDeliveryStreamCommandOutput,
  SimTagDeliveryStreamCommand,
  SimTagDeliveryStreamCommandOutput,
  SimUntagDeliveryStreamCommand,
  SimUntagDeliveryStreamCommandOutput,
} from "./tag.command.js";

/**
 * The commands that read and change a delivery stream's tags.
 */
export class SimFirehoseTagCommands {
  readonly #access: SimFirehoseDeliveryStreamAccess;

  constructor(access: SimFirehoseDeliveryStreamAccess) {
    this.#access = access;
  }

  /**
   * Add tags to a delivery stream, replacing the value of a key it holds.
   */
  tag(
    command: SimTagDeliveryStreamCommand,
    options?: SimFirehoseRequestOptions,
  ): SimTagDeliveryStreamCommandOutput {
    const { DeliveryStreamName, Tags } = command.input;
    const deliveryStream = this.#access.require(
      "firehose:TagDeliveryStream",
      DeliveryStreamName,
      { ...options, requestConditions: simIamRequestTagConditions(Tags) },
    );

    deliveryStream.tags.apply(
      simAwsTagPairs(
        requireSomeSimFirehose("Tags", Tags).map((tag) => [tag.Key, tag.Value]),
      ),
    );

    return { $metadata: {} };
  }

  /**
   * Take tags off a delivery stream by key.
   */
  untag(
    command: SimUntagDeliveryStreamCommand,
    options?: SimFirehoseRequestOptions,
  ): SimUntagDeliveryStreamCommandOutput {
    const { DeliveryStreamName, TagKeys } = command.input;
    const deliveryStream = this.#access.require(
      "firehose:UntagDeliveryStream",
      DeliveryStreamName,
      {
        ...options,
        requestConditions: simIamTagKeyConditions(TagKeys ?? []),
      },
    );

    const keys = requireSomeSimFirehose("TagKeys", TagKeys);

    for (const key of keys) {
      assertSimFirehoseTagKey(key);
    }

    deliveryStream.tags.remove(keys);

    return { $metadata: {} };
  }

  /**
   * List a delivery stream's tags, a page at a time after the key a request
   * names.
   */
  list(
    command: SimListTagsForDeliveryStreamCommand,
    options?: SimFirehoseRequestOptions,
  ): SimListTagsForDeliveryStreamCommandOutput {
    const { DeliveryStreamName, ExclusiveStartTagKey, Limit } = command.input;
    const { tags } = this.#access.require(
      "firehose:ListTagsForDeliveryStream",
      DeliveryStreamName,
      options,
    );

    return {
      $metadata: {},
      ...simFirehoseTagPage(tags.list(), ExclusiveStartTagKey, Limit),
    };
  }
}
