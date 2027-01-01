import type { CommandHandler } from "../../../../command/command-handler.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import { SimElbV2CommandHandler } from "../sim-elbv2-command-handler.js";
import type { SimElbV2RequestOptions } from "../sim-elbv2-request-options.js";
import type {
  SimModifyTargetGroupAttributesCommand,
  SimModifyTargetGroupAttributesCommandOutput,
} from "./target-group-attributes.command.js";

/**
 * Simulated ELBv2 ModifyTargetGroupAttributesCommand handler.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_ModifyTargetGroupAttributes.html
 */
export class ModifyTargetGroupAttributesCommandHandler
  extends SimElbV2CommandHandler
  implements
    CommandHandler<
      SimModifyTargetGroupAttributesCommand,
      SimModifyTargetGroupAttributesCommandOutput
    >
{
  /**
   * Change the attributes a request names, and report all of them.
   */
  async handle(
    command: SimModifyTargetGroupAttributesCommand,
    options?: SimElbV2RequestOptions,
  ): Promise<SimModifyTargetGroupAttributesCommandOutput> {
    const { TargetGroupArn: targetGroupArn, Attributes: changes } =
      command.input;

    if (targetGroupArn === undefined) {
      throw new SimElbV2ValidationError("TargetGroupArn is required");
    }

    if (changes === undefined || changes.length === 0) {
      throw new SimElbV2ValidationError(
        "Attributes must name at least one attribute",
      );
    }

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorize(
      "ModifyTargetGroupAttributes",
      targetGroupArn,
      options,
    );

    const { attributes } =
      this.stores.targetGroups.requireByArn(targetGroupArn);
    attributes.apply(changes);

    return { $metadata: {}, Attributes: attributes.view() };
  }
}
