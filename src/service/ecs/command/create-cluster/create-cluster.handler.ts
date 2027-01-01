import type { CommandHandler } from "../../../../command/command-handler.js";
import { simEcsAuthorizeTaggedCreate } from "../authorize/sim-ecs-tag-on-create.js";
import { simEcsRefuseInvalidTags } from "../../tag/sim-ecs-tag-rules.js";
import type { SimEcsClusterCounts } from "../../cluster/sim-ecs-cluster-counts.js";
import type { SimEcsClusterArn } from "../../cluster/sim-ecs-cluster-arn.js";
import type { SimEcsClusterCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { CreateClusterFactory } from "./create-cluster-factory.js";
import type {
  SimCreateClusterCommand,
  SimCreateClusterCommandOutput,
} from "./create-cluster.command.js";

/**
 * What a simulated CreateCluster request may declare.
 *
 * Capacity providers and Service Connect defaults are left out because there
 * is no capacity and no service discovery here to attach them to, and a
 * declaration nothing acts on is refused rather than accepted.
 */
const acceptedInput: readonly string[] = [
  "clusterName",
  "settings",
  "configuration",
  "tags",
];

/**
 * Everything a cluster reports, which is what a creation answers with.
 */
const everything = { settings: true, configuration: true, tags: true };

/**
 * Simulated ECS CreateClusterCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/CreateClusterCommand/
 */
export class CreateClusterCommandHandler
  extends SimEcsCommandHandler
  implements
    CommandHandler<SimCreateClusterCommand, SimCreateClusterCommandOutput>
{
  private readonly clusterFactory: CreateClusterFactory;
  private readonly clusterArn: SimEcsClusterArn;
  private readonly counts: SimEcsClusterCounts;

  constructor(context: SimEcsClusterCommandContext) {
    super(context, "CreateCluster", acceptedInput);
    this.clusterFactory = new CreateClusterFactory(context);
    this.clusterArn = context.clusterArn;
    this.counts = context.clusterCounts;
  }

  /**
   * Create a cluster, or hand back the one already holding the name.
   *
   * The name is read before authorization because a malformed request is
   * malformed whoever made it, and nothing is held until the caller has been
   * authorized. A request carrying tags needs `ecs:TagResource` on the
   * cluster as well.
   */
  async handle(
    command: SimCreateClusterCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimCreateClusterCommandOutput> {
    this.refuseUnaccepted(command.input);

    const clusterName = CreateClusterFactory.clusterName(command.input);
    simEcsRefuseInvalidTags(command.input.tags);

    await this.sequence();

    simEcsAuthorizeTaggedCreate(
      this.authorizer,
      {
        operation: "CreateCluster",
        resource: "*",
        createdArn: this.clusterArn.make(clusterName),
        tags: command.input.tags,
      },
      options,
    );

    const cluster = this.clusterFactory.make(command.input, clusterName);

    return {
      $metadata: {},
      cluster: cluster.toOutput(everything, this.counts.of(clusterName)),
    };
  }
}
