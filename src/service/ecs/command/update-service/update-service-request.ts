import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimEcsClientException } from "../../error/sim-ecs.error.js";
import { simEcsDesiredCount } from "../../service/sim-ecs-desired-count.js";
import type { SimEcsServiceSettingsChanges } from "../../service/sim-ecs-service.js";
import { SimEcsTaskDefinitionId } from "../../task-definition/sim-ecs-task-definition-id.js";
import type { SimUpdateServiceCommandInput } from "./update-service.command.js";

/**
 * What one `UpdateService` request asked to change.
 *
 * Every change is optional on real ECS, and a request making none is refused
 * here rather than answered with the service unchanged: an update that changes
 * nothing is a request that has lost what it meant to say.
 */
export class SimEcsUpdateServiceRequest {
  public readonly taskDefinitionId: SimEcsTaskDefinitionId | undefined;
  public readonly desiredCount: number | undefined;
  public readonly settings: SimEcsServiceSettingsChanges;
  public readonly forcesDeployment: boolean;

  constructor(
    input: SimUpdateServiceCommandInput,
    accountRegionScope: SimAwsAccountRegionScope,
  ) {
    const {
      cluster: _cluster,
      service: _service,
      taskDefinition,
      desiredCount,
      forceNewDeployment,
      ...settings
    } = input;

    this.taskDefinitionId =
      taskDefinition === undefined
        ? undefined
        : SimEcsTaskDefinitionId.parse(taskDefinition, accountRegionScope);
    this.desiredCount =
      desiredCount === undefined ? undefined : simEcsDesiredCount(desiredCount);
    this.settings = settings;
    this.forcesDeployment = forceNewDeployment ?? false;

    this.refuseEmpty([
      taskDefinition,
      desiredCount,
      forceNewDeployment,
      ...Object.values(settings),
    ]);
  }

  private refuseEmpty(changes: readonly unknown[]): void {
    if (changes.every((change) => change === undefined)) {
      throw new SimEcsClientException(
        "UpdateService needs something to change, such as a desiredCount or " +
          "a taskDefinition.",
      );
    }
  }
}
