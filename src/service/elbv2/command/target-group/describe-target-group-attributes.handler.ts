import type { CommandHandler } from "../../../../command/command-handler.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import { SimElbV2CommandHandler } from "../sim-elbv2-command-handler.js";
import type { SimElbV2RequestOptions } from "../sim-elbv2-request-options.js";
import type {
  SimDescribeTargetGroupAttributesCommand,
  SimDescribeTargetGroupAttributesCommandOutput,
} from "./target-group-attributes.command.js";

/**
 * Simulated ELBv2 DescribeTargetGroupAttributesCommand handler.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_DescribeTargetGroupAttributes.html
 */
export class DescribeTargetGroupAttributesCommandHandler
  extends SimElbV2CommandHandler
  implements
    CommandHandler<
      SimDescribeTargetGroupAttributesCommand,
      SimDescribeTargetGroupAttributesCommandOutput
    >
{
  /**
   * Report every attribute a target group has.
   *
   * Like the other describes, this supports no resource-level permission, so
   * only a policy whose Resource is `*` allows it.
   */
  async handle(
    command: SimDescribeTargetGroupAttributesCommand,
    options?: SimElbV2RequestOptions,
  ): Promise<SimDescribeTargetGroupAttributesCommandOutput> {
    const { TargetGroupArn: targetGroupArn } = command.input;

    if (targetGroupArn === undefined) {
      throw new SimElbV2ValidationError("TargetGroupArn is required");
    }

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorizeAnyResource(
      "DescribeTargetGroupAttributes",
      options,
    );

    const { attributes } =
      this.stores.targetGroups.requireByArn(targetGroupArn);

    return { $metadata: {}, Attributes: attributes.view() };
  }
}
