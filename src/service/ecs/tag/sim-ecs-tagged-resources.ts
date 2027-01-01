import type { SimEcsClusterStore } from "../cluster/sim-ecs-cluster-store.js";
import type { SimEcsServiceStore } from "../service/sim-ecs-service-store.js";
import { parseSimEcsArn } from "../sim-ecs-arn.js";
import type { SimEcsTaskDefinitionStore } from "../task-definition/sim-ecs-task-definition-store.js";
import type { SimEcsTaskStore } from "../task/sim-ecs-task-store.js";
import type { SimEcsTags } from "./sim-ecs-tags.js";

interface SimEcsTaggedResourcesProperties {
  readonly clusters: SimEcsClusterStore;
  readonly services: SimEcsServiceStore;
  readonly tasks: SimEcsTaskStore;
  readonly taskDefinitions: SimEcsTaskDefinitionStore;
}

/**
 * Finds the tags of anything simulated ECS holds, by its ARN.
 *
 * The tagging operations and the IAM tag conditions both read tags this way.
 */
export class SimEcsTaggedResources {
  private readonly stores: SimEcsTaggedResourcesProperties;

  constructor(stores: SimEcsTaggedResourcesProperties) {
    this.stores = stores;
  }

  /**
   * The tags held by the resource this ARN names, where it is there.
   *
   * The whole ARN has to match, so one naming another Account or Region finds
   * nothing.
   */
  find(arn: string): SimEcsTags | undefined {
    const { clusters, services, tasks, taskDefinitions } = this.stores;
    const { resourceType, resourceId = "" } = parseSimEcsArn(arn) ?? {};
    const [first = "", second = ""] = resourceId.split("/", 2);

    switch (resourceType) {
      case "cluster": {
        const cluster = clusters.findActive(first);

        return cluster?.clusterArn === arn ? cluster.tags : undefined;
      }
      case "service": {
        const service = services.findActive(first, second);

        return service?.serviceArn === arn ? service.tags : undefined;
      }
      case "task": {
        const task = tasks.find(second);

        return task?.taskArn === arn ? task.tags : undefined;
      }
      case "task-definition": {
        return taskDefinitions
          .revisions()
          .find(({ taskDefinitionArn }) => taskDefinitionArn === arn)?.tags;
      }
      case undefined:
      default: {
        return undefined;
      }
    }
  }
}
