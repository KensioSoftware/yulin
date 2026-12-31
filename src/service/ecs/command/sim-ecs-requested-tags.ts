import {
  SimEcsInvalidParameterException,
  SimEcsResourceNotFoundException,
} from "../error/sim-ecs.error.js";
import { parseSimEcsArn } from "../sim-ecs-arn.js";
import type { SimEcsTaggedResources } from "../tag/sim-ecs-tagged-resources.js";
import type { SimEcsTags } from "../tag/sim-ecs-tags.js";

/**
 * The resource types that hold tags here.
 */
const taggableTypes: ReadonlySet<string> = new Set([
  "cluster",
  "service",
  "task",
  "task-definition",
]);

/**
 * The resource a tagging operation is about.
 */
export class SimEcsRequestedTags {
  private readonly tagged: SimEcsTaggedResources;

  constructor(tagged: SimEcsTaggedResources) {
    this.tagged = tagged;
  }

  /**
   * The ARN a request named, which has to be one ECS tags.
   *
   * A service ARN in the older format, without its cluster, is refused as it
   * is on AWS.
   */
  static requiredArn(resourceArn: string | undefined): string {
    const arn = parseSimEcsArn(resourceArn ?? "");

    if (
      resourceArn === undefined ||
      arn === undefined ||
      !taggableTypes.has(arn.resourceType)
    ) {
      throw new SimEcsInvalidParameterException(
        "resourceArn is the ARN of a cluster, service, task or task " +
          "definition.",
      );
    }

    if (arn.resourceType === "service" && !arn.resourceId.includes("/")) {
      throw new SimEcsInvalidParameterException(
        "Long arn format must be used for tagging operations.",
      );
    }

    return resourceArn;
  }

  /**
   * The tags of a resource that has to be there.
   */
  of(resourceArn: string): SimEcsTags {
    const tags = this.tagged.find(resourceArn);

    if (tags === undefined) {
      throw new SimEcsResourceNotFoundException(
        `The simulated Account and Region hold no ${resourceArn}.`,
      );
    }

    return tags;
  }
}
