import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimEcsTaskDefinitionId } from "../task-definition/sim-ecs-task-definition-id.js";
import type { SimEcsTaskDefinitionStore } from "../task-definition/sim-ecs-task-definition-store.js";
import type { SimEcsTaskDefinition } from "../task-definition/sim-ecs-task-definition.js";
import type { SimEcsService } from "./sim-ecs-service.js";

interface SimEcsServiceRevisionProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly taskDefinitions: SimEcsTaskDefinitionStore;
}

/**
 * Reads back the task definition revision a service is on.
 *
 * It comes from the ARN the service holds. The latest active revision of the
 * family may have moved on since, and scaling a service out is not a
 * deployment.
 */
export class SimEcsServiceRevision {
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly taskDefinitions: SimEcsTaskDefinitionStore;

  constructor(properties: SimEcsServiceRevisionProperties) {
    this.accountRegionScope = properties.accountRegionScope;
    this.taskDefinitions = properties.taskDefinitions;
  }

  /**
   * The revision this service is running.
   */
  of(service: SimEcsService): SimEcsTaskDefinition {
    return this.taskDefinitions.resolve(
      SimEcsTaskDefinitionId.parse(
        service.taskDefinitionArn,
        this.accountRegionScope,
      ),
    );
  }
}
