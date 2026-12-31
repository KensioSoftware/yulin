import type { CommandHandler } from "../../../../command/command-handler.js";
import type { SimArn } from "../../../aws/arn.js";
import type { SimEcsServiceStore } from "../../service/sim-ecs-service-store.js";
import { simEcsReplicaSchedulingStrategy } from "../../service/sim-ecs-service.js";
import type { SimEcsServiceCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import { SimEcsPage } from "../sim-ecs-page.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { SimEcsRequestedCluster } from "../sim-ecs-requested-cluster.js";
import type {
  SimListServicesCommand,
  SimListServicesCommandOutput,
} from "./list-services.command.js";

const acceptedInput: readonly string[] = [
  "cluster",
  "launchType",
  "schedulingStrategy",
  "maxResults",
  "nextToken",
];

/**
 * How many services a page holds when the request does not say, which is fewer
 * than the other ECS listings.
 */
const defaultPageSize = 10;

/**
 * Simulated ECS ListServicesCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/ListServicesCommand/
 */
export class ListServicesCommandHandler
  extends SimEcsCommandHandler
  implements
    CommandHandler<SimListServicesCommand, SimListServicesCommandOutput>
{
  private readonly services: SimEcsServiceStore;
  private readonly requestedCluster: SimEcsRequestedCluster;

  constructor(context: SimEcsServiceCommandContext) {
    super(context, "ListServices", acceptedInput);
    this.services = context.services;
    this.requestedCluster = new SimEcsRequestedCluster(context);
  }

  /**
   * List the ARNs of the active services in a cluster, oldest first.
   *
   * The action has no resource type, so a policy scopes it to a cluster with
   * the `ecs:cluster` condition key.
   */
  async handle(
    command: SimListServicesCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimListServicesCommandOutput> {
    this.refuseUnaccepted(command.input);

    await this.sequence();

    this.authorizer.authorizeInCluster(
      {
        action: "ecs:ListServices",
        clusterArn: this.requestedCluster.arn(command.input.cluster),
      },
      options,
    );

    const {
      launchType,
      schedulingStrategy = simEcsReplicaSchedulingStrategy,
      maxResults = defaultPageSize,
      nextToken,
    } = command.input;
    const { clusterName } = this.requestedCluster.active(command.input.cluster);
    const listed = this.services
      .inCluster(clusterName)
      .filter(
        (service) =>
          schedulingStrategy === simEcsReplicaSchedulingStrategy &&
          (launchType === undefined || service.launchType === launchType),
      );
    const page = new SimEcsPage<SimArn>(
      listed.map((service) => service.serviceArn),
      { maxResults, nextToken },
    );

    return {
      $metadata: {},
      serviceArns: page.items,
      ...(page.nextToken !== undefined && { nextToken: page.nextToken }),
    };
  }
}
