import type { SimEcsKeyValuePair } from "../../task-definition/container/sim-ecs-container-parts.js";
import type { SimEcsEphemeralStorage } from "../../task-definition/sim-ecs-task-definition-parts.js";

/**
 * Minimal structural sim ECS container override.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_ContainerOverride.html
 */
export interface SimEcsContainerOverrideType {
  readonly name?: string | undefined;
  readonly command?: readonly string[] | undefined;
  readonly environment?: readonly SimEcsKeyValuePair[] | undefined;
  readonly cpu?: number | undefined;
  readonly memory?: number | undefined;
  readonly memoryReservation?: number | undefined;
}

/**
 * Minimal structural sim ECS task override.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_TaskOverride.html
 */
export interface SimEcsTaskOverrideType {
  readonly taskRoleArn?: string | undefined;
  readonly executionRoleArn?: string | undefined;
  readonly cpu?: string | undefined;
  readonly memory?: string | undefined;
  readonly ephemeralStorage?: SimEcsEphemeralStorage | undefined;
  readonly containerOverrides?:
    | readonly SimEcsContainerOverrideType[]
    | undefined;
}
