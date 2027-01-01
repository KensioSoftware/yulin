import type { CommandHandler } from "../../../../command/command-handler.js";
import { simIamRequestTagConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import { SimEcsInvalidParameterException } from "../../error/sim-ecs.error.js";
import {
  simEcsMaximumTags,
  simEcsRefuseInvalidTags,
} from "../../tag/sim-ecs-tag-rules.js";
import type { SimEcsTagCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { SimEcsRequestedTags } from "../sim-ecs-requested-tags.js";
import type {
  SimTagResourceCommand,
  SimTagResourceCommandOutput,
} from "./tag-resource.command.js";

const acceptedInput: readonly string[] = ["resourceArn", "tags"];

/**
 * Simulated ECS TagResourceCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/TagResourceCommand/
 */
export class TagResourceCommandHandler
  extends SimEcsCommandHandler
  implements CommandHandler<SimTagResourceCommand, SimTagResourceCommandOutput>
{
  private readonly requested: SimEcsRequestedTags;

  constructor(context: SimEcsTagCommandContext) {
    super(context, "TagResource", acceptedInput);
    this.requested = new SimEcsRequestedTags(context.tagged);
  }

  /**
   * Add tags to a resource, leaving the ones the request does not name.
   */
  async handle(
    command: SimTagResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimTagResourceCommandOutput> {
    this.refuseUnaccepted(command.input);

    const { tags } = command.input;
    if (tags === undefined) {
      throw new SimEcsInvalidParameterException(
        "TagResource needs the tags to add.",
      );
    }

    const resourceArn = SimEcsRequestedTags.requiredArn(
      command.input.resourceArn,
    );
    simEcsRefuseInvalidTags(tags);

    await this.sequence();

    this.authorizer.authorizeResource(
      "ecs:TagResource",
      resourceArn,
      options,
      simIamRequestTagConditions(
        tags.map((tag) => ({ Key: tag.key, Value: tag.value })),
      ),
    );

    const held = this.requested.of(resourceArn);
    const added = tags.filter((tag) => !held.has(tag.key ?? ""));

    if (held.count + added.length > simEcsMaximumTags) {
      throw new SimEcsInvalidParameterException(
        `A resource takes at most ${String(simEcsMaximumTags)} tags.`,
      );
    }

    held.put(tags);

    return { $metadata: {} };
  }
}
