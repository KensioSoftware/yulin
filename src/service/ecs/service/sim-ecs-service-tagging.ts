import type { SimEcsTag } from "../task-definition/sim-ecs-task-definition-parts.js";
import {
  simEcsManagedTags,
  simEcsTagSource,
  simEcsTaskTags,
  type SimEcsTagSource,
} from "../tag/sim-ecs-propagated-tags.js";
import type { SimEcsTags } from "../tag/sim-ecs-tags.js";

/**
 * How a request asked for a service's tasks to be tagged.
 */
export interface SimEcsServiceTaggingType {
  readonly propagateTags?: string | undefined;
  readonly enableECSManagedTags?: boolean | undefined;
}

/**
 * Where the tasks of one simulated ECS service take their tags from.
 */
export class SimEcsServiceTagging {
  private readonly source: SimEcsTagSource;
  private readonly isManaged: boolean;

  constructor(declared: SimEcsServiceTaggingType) {
    this.source = simEcsTagSource(declared.propagateTags, [
      "TASK_DEFINITION",
      "SERVICE",
      "NONE",
    ]);
    this.isManaged = declared.enableECSManagedTags ?? false;
  }

  /**
   * This tagging with whatever an update supplied laid over it.
   */
  updatedWith(changes: SimEcsServiceTaggingType): SimEcsServiceTagging {
    return new SimEcsServiceTagging({
      propagateTags: changes.propagateTags ?? this.source,
      enableECSManagedTags: changes.enableECSManagedTags ?? this.isManaged,
    });
  }

  /**
   * The tags a task the service starts now has.
   */
  taskTags(
    service: {
      readonly clusterName: string;
      readonly serviceName: string;
      readonly tags: SimEcsTags;
    },
    taskDefinitionTags: readonly SimEcsTag[],
  ): SimEcsTags {
    return simEcsTaskTags({
      source: this.source,
      taskDefinitionTags,
      serviceTags: service.tags.toOutput(),
      managedTags: simEcsManagedTags(
        this.isManaged,
        service.clusterName,
        service.serviceName,
      ),
    });
  }

  /**
   * This tagging as a described service reports it.
   */
  toOutput(): SimEcsServiceTaggingType {
    return {
      propagateTags: this.source,
      enableECSManagedTags: this.isManaged,
    };
  }
}
