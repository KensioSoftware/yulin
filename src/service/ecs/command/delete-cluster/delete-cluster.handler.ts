import type { CommandHandler } from "../../../../command/command-handler.js";
import type { SimEcsClusterArn } from "../../cluster/sim-ecs-cluster-arn.js";
import type { SimEcsClusterCounts } from "../../cluster/sim-ecs-cluster-counts.js";
import type { SimEcsCluster } from "../../cluster/sim-ecs-cluster.js";
import type { SimEcsClusterStore } from "../../cluster/sim-ecs-cluster-store.js";
import {
  SimEcsClientException,
  SimEcsClusterContainsServicesException,
  SimEcsClusterContainsTasksException,
  SimEcsClusterNotFoundException,
} from "../../error/sim-ecs.error.js";
import type { SimEcsClusterCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import type {
  SimDeleteClusterCommand,
  SimDeleteClusterCommandOutput,
} from "./delete-cluster.command.js";

const acceptedInput: readonly string[] = ["cluster"];

/**
 * Simulated ECS DeleteClusterCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/DeleteClusterCommand/
 */
export class DeleteClusterCommandHandler
  extends SimEcsCommandHandler
  implements
    CommandHandler<SimDeleteClusterCommand, SimDeleteClusterCommandOutput>
{
  private readonly clusters: SimEcsClusterStore;
  private readonly clusterArn: SimEcsClusterArn;
  private readonly counts: SimEcsClusterCounts;

  constructor(context: SimEcsClusterCommandContext) {
    super(context, "DeleteCluster", acceptedInput);
    this.clusters = context.clusters;
    this.clusterArn = context.clusterArn;
    this.counts = context.clusterCounts;
  }

  /**
   * Delete a cluster, which marks it `INACTIVE` rather than removing it.
   *
   * The deleted cluster is what the response reports, as real ECS reports it,
   * and it stays describable afterwards. Creating a cluster of the same name
   * again makes a new active one. A cluster still holding services or tasks is
   * refused.
   */
  async handle(
    command: SimDeleteClusterCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimDeleteClusterCommandOutput> {
    this.refuseUnaccepted(command.input);

    const identifier = this.requiredCluster(command);
    const clusterName = this.clusterArn.clusterName(identifier);

    await this.sequence();

    this.authorizer.authorizeCluster(
      "ecs:DeleteCluster",
      clusterName === undefined
        ? identifier
        : this.clusterArn.make(clusterName),
      options,
    );

    const cluster = this.deletable(clusterName, identifier);
    this.refuseBusy(cluster.clusterName);
    cluster.markDeleted();

    return {
      $metadata: {},
      cluster: cluster.toOutput(
        { settings: true, configuration: true, tags: true },
        this.counts.of(cluster.clusterName),
      ),
    };
  }

  /**
   * The cluster the request named.
   *
   * Real ECS makes this required, unlike the operations that read a cluster,
   * so a request naming none is refused rather than taken as meaning the
   * `default` cluster. Deleting a cluster nobody asked to delete is the one
   * answer worth being strict about.
   */
  private requiredCluster(command: SimDeleteClusterCommand): string {
    const { cluster } = command.input;

    if (cluster === undefined || cluster === "") {
      throw new SimEcsClientException(
        "DeleteCluster needs the cluster to delete, named by its short name " +
          "or its full ARN.",
      );
    }

    return cluster;
  }

  private refuseBusy(clusterName: string): void {
    const activity = this.counts.of(clusterName);

    if (activity.activeServicesCount > 0) {
      throw new SimEcsClusterContainsServicesException(
        "The Cluster cannot be deleted while Services are active.",
      );
    }

    if (activity.runningTasksCount + activity.pendingTasksCount > 0) {
      throw new SimEcsClusterContainsTasksException(
        "The Cluster cannot be deleted while Tasks are active.",
      );
    }
  }

  private deletable(
    clusterName: string | undefined,
    identifier: string,
  ): SimEcsCluster {
    const cluster =
      clusterName === undefined
        ? undefined
        : this.clusters.findActive(clusterName);

    if (cluster === undefined) {
      throw new SimEcsClusterNotFoundException(
        `The simulated Account and Region hold no active cluster ` +
          `${identifier}.`,
      );
    }

    return cluster;
  }
}
