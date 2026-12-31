import { SimEcsClientException } from "../error/sim-ecs.error.js";
import type { SimEcsContainerDefinition } from "./container/sim-ecs-container-definition.js";
import type { SimEcsContainerDefinitions } from "./container/sim-ecs-container-definitions.js";
import { simEcsRefuseInvalidDependencies } from "./container/sim-ecs-container-dependencies.js";
import type { SimEcsTaskDefinitionSettings } from "./sim-ecs-task-definition-settings.js";

/**
 * Refuse a registration no task could be started from.
 *
 * These are the rules that take the containers and the settings together, or
 * more than one container.
 */
export function simEcsRefuseUnrunnableDefinition(
  containers: SimEcsContainerDefinitions,
  settings: SimEcsTaskDefinitionSettings,
): void {
  const declared = containers.all();

  if (declared.every((container) => !container.isEssential)) {
    throw new SimEcsClientException(
      "A task definition must have at least one essential container.",
    );
  }

  simEcsRefuseInvalidDependencies(declared);
  refuseSecretsWithoutRole(declared, settings);

  if (settings.requiresFargate && !settings.supportsFargate) {
    throw new SimEcsClientException(
      "A task definition that requires FARGATE needs the awsvpc network " +
        "mode, and cpu and memory for the whole task.",
    );
  }
}

/**
 * The execution Role is who the secrets are read as.
 */
function refuseSecretsWithoutRole(
  containers: readonly SimEcsContainerDefinition[],
  settings: SimEcsTaskDefinitionSettings,
): void {
  if (
    (settings.executionRoleArn ?? "") === "" &&
    containers.some((container) => container.secrets.length > 0)
  ) {
    throw new SimEcsClientException(
      "When you are specifying container secrets, you must also specify a " +
        "value for 'executionRoleArn'.",
    );
  }
}
