import type { CommandHandler } from "../../../../command/command-handler.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import { SimElbV2CommandHandler } from "../sim-elbv2-command-handler.js";
import type { SimElbV2RequestOptions } from "../sim-elbv2-request-options.js";
import type {
  SimSetIpAddressTypeCommand,
  SimSetIpAddressTypeCommandOutput,
} from "./load-balancer.command.js";

/**
 * Simulated ELBv2 SetIpAddressTypeCommand handler.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_SetIpAddressType.html
 */
export class SetIpAddressTypeCommandHandler
  extends SimElbV2CommandHandler
  implements
    CommandHandler<
      SimSetIpAddressTypeCommand,
      SimSetIpAddressTypeCommandOutput
    >
{
  /**
   * Change the type of address a load balancer answers on.
   */
  async handle(
    command: SimSetIpAddressTypeCommand,
    options?: SimElbV2RequestOptions,
  ): Promise<SimSetIpAddressTypeCommandOutput> {
    const { LoadBalancerArn: loadBalancerArn, IpAddressType: ipAddressType } =
      command.input;

    if (loadBalancerArn === undefined || ipAddressType === undefined) {
      throw new SimElbV2ValidationError(
        "LoadBalancerArn and IpAddressType are required",
      );
    }

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    this.authorizer.authorize("SetIpAddressType", loadBalancerArn, options);

    this.stores.loadBalancers
      .requireByArn(loadBalancerArn)
      .changeIpAddressType(ipAddressType);

    return { $metadata: {}, IpAddressType: ipAddressType };
  }
}
