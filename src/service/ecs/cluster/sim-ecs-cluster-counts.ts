import type { SimEcsServiceStore } from "../service/sim-ecs-service-store.js";
import type { SimEcsTaskStore } from "../task/sim-ecs-task-store.js";
import type { SimEcsClusterActivity } from "./sim-ecs-cluster.js";

interface SimEcsClusterCountsProperties {
  readonly tasks: SimEcsTaskStore;
  readonly services: SimEcsServiceStore;
}

/**
 * Counts what each simulated cluster is running.
 */
export class SimEcsClusterCounts {
  private readonly tasks: SimEcsTaskStore;
  private readonly services: SimEcsServiceStore;

  constructor(properties: SimEcsClusterCountsProperties) {
    this.tasks = properties.tasks;
    this.services = properties.services;
  }

  /**
   * What the cluster of this name is running now.
   */
  of(clusterName: string): SimEcsClusterActivity {
    return {
      runningTasksCount: this.tasks.count(clusterName, "RUNNING"),
      pendingTasksCount: this.tasks.count(clusterName, "PROVISIONING"),
      activeServicesCount: this.services.inCluster(clusterName).length,
    };
  }
}
