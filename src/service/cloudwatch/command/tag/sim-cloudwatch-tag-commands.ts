import type { SimAwsResourceTags } from "../../../aws/tag/sim-aws-resource-tags.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  type SimIamConditions,
  simIamRequestTagConditions,
  simIamTagKeyConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import { simCloudWatchAlarmArn } from "../../alarm/sim-cloudwatch-alarm-arn.js";
import type { SimCloudWatchAlarmStore } from "../../alarm/sim-cloudwatch-alarm-store.js";
import {
  SimCloudWatchMissingRequiredParameterException,
  SimCloudWatchResourceNotFoundException,
} from "../../error/sim-cloudwatch.error.js";
import type { SimCloudWatchAuthorizer } from "../authorize/sim-cloudwatch-authorizer.js";
import type { SimCloudWatchRequestOptions } from "../sim-cloudwatch-request-options.js";
import { simCloudWatchTagPairs } from "./sim-cloudwatch-tag-pairs.js";
import type {
  SimCloudWatchListTagsForResourceCommand,
  SimCloudWatchListTagsForResourceCommandOutput,
  SimCloudWatchTagResourceCommand,
  SimCloudWatchTagResourceCommandOutput,
  SimCloudWatchUntagResourceCommand,
  SimCloudWatchUntagResourceCommandOutput,
} from "./tag.command.js";

interface SimCloudWatchTagCommandsProperties {
  readonly alarms: SimCloudWatchAlarmStore;
  readonly authorizer: SimCloudWatchAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The commands that tag an alarm, take tags off it and list them.
 *
 * Alarms are the only taggable CloudWatch resource here.
 */
export class SimCloudWatchTagCommands {
  readonly #alarms: SimCloudWatchAlarmStore;
  readonly #authorizer: SimCloudWatchAuthorizer;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimCloudWatchTagCommandsProperties) {
    this.#alarms = properties.alarms;
    this.#authorizer = properties.authorizer;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Add tags to an alarm, replacing the value of any key it holds.
   */
  tagResource(
    { input }: SimCloudWatchTagResourceCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimCloudWatchTagResourceCommandOutput {
    this.#tagsOf(
      "cloudwatch:TagResource",
      input.ResourceARN,
      options,
      simIamRequestTagConditions(input.Tags),
    ).apply(simCloudWatchTagPairs(input.Tags));

    return { $metadata: {} };
  }

  /**
   * Take the keys a request names off an alarm.
   */
  untagResource(
    { input }: SimCloudWatchUntagResourceCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimCloudWatchUntagResourceCommandOutput {
    this.#tagsOf(
      "cloudwatch:UntagResource",
      input.ResourceARN,
      options,
      simIamTagKeyConditions(input.TagKeys),
    ).remove(input.TagKeys ?? []);

    return { $metadata: {} };
  }

  /**
   * The tags an alarm holds.
   */
  listTagsForResource(
    { input }: SimCloudWatchListTagsForResourceCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimCloudWatchListTagsForResourceCommandOutput {
    const tags = this.#tagsOf(
      "cloudwatch:ListTagsForResource",
      input.ResourceARN,
      options,
      {},
    );

    return { $metadata: {}, Tags: tags.list() };
  }

  #tagsOf(
    action: string,
    arn: string | undefined,
    options: SimCloudWatchRequestOptions | undefined,
    conditions: SimIamConditions,
  ): SimAwsResourceTags {
    if (arn === undefined) {
      throw new SimCloudWatchMissingRequiredParameterException(
        "The parameter ResourceARN must be present.",
      );
    }

    const prefix = simCloudWatchAlarmArn(this.#accountRegionScope, "");
    const alarmName = arn.startsWith(prefix) ? arn.slice(prefix.length) : "";

    this.#authorizer.authorizeAlarm(
      action,
      alarmName,
      options?.caller,
      conditions,
    );

    const alarm = this.#alarms.findAny(alarmName);

    if (alarm === undefined) {
      throw new SimCloudWatchResourceNotFoundException(
        `Resource ${arn} does not exist, or is not an alarm.`,
      );
    }

    return alarm.tags;
  }
}
