import type { SimEcsTag } from "../task-definition/sim-ecs-task-definition-parts.js";
import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import { SimEcsTags } from "./sim-ecs-tags.js";

/**
 * Where a new task may take tags from besides its own request.
 */
export type SimEcsTagSource = "TASK_DEFINITION" | "SERVICE" | "NONE";

interface SimEcsTaskTagsProperties {
  readonly source: SimEcsTagSource;
  readonly taskDefinitionTags: readonly SimEcsTag[];
  readonly serviceTags?: readonly SimEcsTag[] | undefined;
  readonly requestTags?: readonly SimEcsTag[] | undefined;
  /** The tags ECS adds itself, where the request turned them on. */
  readonly managedTags: readonly SimEcsTag[];
}

/**
 * Read a request's `propagateTags`, which is `NONE` when it says nothing.
 */
export function simEcsTagSource(
  requested: string | undefined,
  accepted: readonly SimEcsTagSource[],
): SimEcsTagSource {
  const source = accepted.find((candidate) => candidate === requested);

  if (requested === undefined) {
    return "NONE";
  }

  if (source === undefined) {
    throw new SimEcsInvalidParameterException(
      `propagateTags ${requested} is not one of ${accepted.join(", ")}.`,
    );
  }

  return source;
}

/**
 * The tags ECS adds to a task when `enableECSManagedTags` is on.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/ecs-using-tags.html
 */
export function simEcsManagedTags(
  isEnabled: boolean | undefined,
  clusterName: string,
  serviceName?: string,
): readonly SimEcsTag[] {
  if (isEnabled !== true) {
    return [];
  }

  return [
    { key: "aws:ecs:clusterName", value: clusterName },
    ...(serviceName === undefined
      ? []
      : [{ key: "aws:ecs:serviceName", value: serviceName }]),
  ];
}

/**
 * The tags a new task starts with.
 *
 * A tag the request gave wins over a propagated one with the same key.
 */
export function simEcsTaskTags(
  properties: SimEcsTaskTagsProperties,
): SimEcsTags {
  const propagated: Readonly<
    Record<SimEcsTagSource, readonly SimEcsTag[] | undefined>
  > = {
    TASK_DEFINITION: properties.taskDefinitionTags,
    SERVICE: properties.serviceTags,
    NONE: undefined,
  };

  return new SimEcsTags(
    propagated[properties.source],
    properties.requestTags,
    properties.managedTags,
  );
}
