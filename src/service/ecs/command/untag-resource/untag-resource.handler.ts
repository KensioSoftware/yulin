import type { CommandHandler } from "../../../../command/command-handler.js";
import { simIamTagKeyConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import { SimEcsInvalidParameterException } from "../../error/sim-ecs.error.js";
import { simEcsRefuseInvalidTagKey } from "../../tag/sim-ecs-tag-rules.js";
import type { SimEcsTagCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { SimEcsRequestedTags } from "../sim-ecs-requested-tags.js";
import type {
  SimUntagResourceCommand,
  SimUntagResourceCommandOutput,
} from "./untag-resource.command.js";

const acceptedInput: readonly string[] = ["resourceArn", "tagKeys"];

/**
 * Simulated ECS UntagResourceCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/UntagResourceCommand/
 */
export class UntagResourceCommandHandler
  extends SimEcsCommandHandler
  implements
    CommandHandler<SimUntagResourceCommand, SimUntagResourceCommandOutput>
{
  private readonly requested: SimEcsRequestedTags;

  constructor(context: SimEcsTagCommandContext) {
    super(context, "UntagResource", acceptedInput);
    this.requested = new SimEcsRequestedTags(context.tagged);
  }

  /**
   * Remove tags from a resource by their keys.
   */
  async handle(
    command: SimUntagResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimUntagResourceCommandOutput> {
    this.refuseUnaccepted(command.input);

    const { tagKeys } = command.input;
    if (tagKeys === undefined) {
      throw new SimEcsInvalidParameterException(
        "UntagResource needs the tagKeys to remove.",
      );
    }

    for (const key of tagKeys) {
      simEcsRefuseInvalidTagKey(key);
    }

    const resourceArn = SimEcsRequestedTags.requiredArn(
      command.input.resourceArn,
    );

    await this.sequence();

    this.authorizer.authorizeResource(
      "ecs:UntagResource",
      resourceArn,
      options,
      simIamTagKeyConditions(tagKeys),
    );
    this.requested.of(resourceArn).remove(tagKeys);

    return { $metadata: {} };
  }
}
