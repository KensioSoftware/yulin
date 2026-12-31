import type { CommandHandler } from "../../../../command/command-handler.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import type { SimElbV2TargetFunctions } from "../../target-group/sim-elbv2-target-functions.js";
import {
  SimElbV2CommandHandler,
  type SimElbV2CommandHandlerProperties,
} from "../sim-elbv2-command-handler.js";
import type { SimElbV2RequestOptions } from "../sim-elbv2-request-options.js";
import type {
  SimRegisterTargetsCommand,
  SimRegisterTargetsCommandOutput,
} from "./target.command.js";

interface RegisterTargetsCommandHandlerProperties extends SimElbV2CommandHandlerProperties {
  /** The functions a target can name, where there are any to check against. */
  readonly functions?: SimElbV2TargetFunctions | undefined;
}

/**
 * Simulated ELBv2 RegisterTargetsCommand handler.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_RegisterTargets.html
 */
export class RegisterTargetsCommandHandler
  extends SimElbV2CommandHandler
  implements
    CommandHandler<SimRegisterTargetsCommand, SimRegisterTargetsCommandOutput>
{
  private readonly functions: SimElbV2TargetFunctions | undefined;

  constructor(properties: RegisterTargetsCommandHandlerProperties) {
    super(properties);
    this.functions = properties.functions;
  }

  /**
   * Put targets into a target group.
   *
   * What a target may be is the target group's business rather than this
   * handler's, so a function ARN in an address group and an address in a
   * function group are both refused by the group's own type. That
   * type also refuses a function that does not exist, or that does not grant
   * the load balancer the invoke action.
   */
  async handle(
    command: SimRegisterTargetsCommand,
    options?: SimElbV2RequestOptions,
  ): Promise<SimRegisterTargetsCommandOutput> {
    const { TargetGroupArn: targetGroupArn, Targets: targets } = command.input;

    if (targetGroupArn === undefined) {
      throw new SimElbV2ValidationError("TargetGroupArn is required");
    }

    if (targets === undefined || targets.length === 0) {
      throw new SimElbV2ValidationError(
        "Targets must name at least one target",
      );
    }

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorize("RegisterTargets", targetGroupArn, options);

    const targetGroup = this.stores.targetGroups.requireByArn(targetGroupArn);
    targetGroup.register(targets, this.functions);

    return { $metadata: {} };
  }
}
