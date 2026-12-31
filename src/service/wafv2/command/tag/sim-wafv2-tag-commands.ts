import {
  type SimIamConditions,
  simIamRequestTagRecordConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import { SimWafNonexistentItemException } from "../../error/sim-wafv2.error.js";
import type { SimWafResource } from "../../resource/sim-waf-resource.js";
import {
  type SimWafResourcesByArn,
  simWafTagRecord,
} from "../../resource/sim-waf-resource-tags.js";
import type { SimWafAuthorizer } from "../authorize/sim-wafv2-authorizer.js";
import { requiredSimWafArn } from "../sim-wafv2-input.js";
import { SimWafPage } from "../sim-wafv2-page.js";
import type { SimWafRequestOptions } from "../sim-wafv2-request-options.js";
import type {
  SimWafListTagsForResourceCommand,
  SimWafListTagsForResourceCommandOutput,
  SimWafTagResourceCommand,
  SimWafTagResourceCommandOutput,
  SimWafUntagResourceCommand,
  SimWafUntagResourceCommandOutput,
} from "./tag.command.js";

interface SimWafTagCommandsProperties {
  readonly stores: readonly SimWafResourcesByArn[];
  readonly authorizer: SimWafAuthorizer;
}

/**
 * The commands that tag a WAFv2 resource, take tags off it and list them.
 *
 * A request names the resource by its ARN, whichever kind of resource it is.
 */
export class SimWafTagCommands {
  readonly #stores: readonly SimWafResourcesByArn[];
  readonly #authorizer: SimWafAuthorizer;

  constructor(properties: SimWafTagCommandsProperties) {
    this.#stores = properties.stores;
    this.#authorizer = properties.authorizer;
  }

  /**
   * List the tags of a resource.
   */
  listTagsForResource(
    command: SimWafListTagsForResourceCommand,
    options?: SimWafRequestOptions,
  ): SimWafListTagsForResourceCommandOutput {
    const { ResourceARN: arn, Limit, NextMarker } = command.input;
    const resource = this.require(arn, "wafv2:ListTagsForResource", options);
    const page = new SimWafPage({
      listed: Object.entries(resource.tags),
      limit: Limit,
      nextMarker: NextMarker,
    });

    return {
      $metadata: {},
      TagInfoForResource: {
        ResourceARN: resource.arn,
        TagList: page.items.map(([Key, Value]) => ({ Key, Value })),
      },
      NextMarker: page.nextMarker,
    };
  }

  /**
   * Add tags to a resource, replacing the value of any key it has.
   */
  tagResource(
    command: SimWafTagResourceCommand,
    options?: SimWafRequestOptions,
  ): SimWafTagResourceCommandOutput {
    const tags = simWafTagRecord(command.input.Tags ?? []);
    const resource = this.require(
      command.input.ResourceARN,
      "wafv2:TagResource",
      options,
      simIamRequestTagRecordConditions(tags),
    );

    resource.replaceTags({ ...resource.tags, ...tags });

    return { $metadata: {} };
  }

  /**
   * Take tags off a resource by key. A key it does not have is passed over.
   */
  untagResource(
    command: SimWafUntagResourceCommand,
    options?: SimWafRequestOptions,
  ): SimWafUntagResourceCommandOutput {
    const keys = command.input.TagKeys ?? [];
    const resource = this.require(
      command.input.ResourceARN,
      "wafv2:UntagResource",
      options,
      simIamTagKeyConditions(keys),
    );

    resource.replaceTags(
      Object.fromEntries(
        Object.entries(resource.tags).filter(([key]) => !keys.includes(key)),
      ),
    );

    return { $metadata: {} };
  }

  private require(
    resourceArn: string | undefined,
    action: string,
    options: SimWafRequestOptions | undefined,
    conditions?: SimIamConditions,
  ): SimWafResource {
    const arn = requiredSimWafArn(resourceArn, "ResourceARN");

    this.#authorizer.authorizeResource(
      action,
      arn,
      options?.caller,
      conditions,
    );

    const resource = this.#stores
      .values()
      .map((store) => store.findByArn(arn))
      .find((candidate) => candidate !== undefined);

    if (resource === undefined) {
      throw new SimWafNonexistentItemException(
        `AWS WAF couldn't perform the operation because your resource ` +
          `doesn't exist: ${arn}.`,
      );
    }

    return resource;
  }
}
