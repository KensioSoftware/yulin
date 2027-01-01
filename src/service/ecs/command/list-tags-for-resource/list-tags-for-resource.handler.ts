import type { CommandHandler } from "../../../../command/command-handler.js";
import type { SimEcsTagCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { SimEcsRequestedTags } from "../sim-ecs-requested-tags.js";
import type {
  SimListTagsForResourceCommand,
  SimListTagsForResourceCommandOutput,
} from "./list-tags-for-resource.command.js";

const acceptedInput: readonly string[] = ["resourceArn"];

/**
 * Simulated ECS ListTagsForResourceCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/ListTagsForResourceCommand/
 */
export class ListTagsForResourceCommandHandler
  extends SimEcsCommandHandler
  implements
    CommandHandler<
      SimListTagsForResourceCommand,
      SimListTagsForResourceCommandOutput
    >
{
  private readonly requested: SimEcsRequestedTags;

  constructor(context: SimEcsTagCommandContext) {
    super(context, "ListTagsForResource", acceptedInput);
    this.requested = new SimEcsRequestedTags(context.tagged);
  }

  /**
   * List the tags of a resource.
   */
  async handle(
    command: SimListTagsForResourceCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimListTagsForResourceCommandOutput> {
    this.refuseUnaccepted(command.input);

    const resourceArn = SimEcsRequestedTags.requiredArn(
      command.input.resourceArn,
    );

    await this.sequence();

    this.authorizer.authorizeResource(
      "ecs:ListTagsForResource",
      resourceArn,
      options,
    );

    return {
      $metadata: {},
      tags: this.requested.of(resourceArn).toOutput(),
    };
  }
}
