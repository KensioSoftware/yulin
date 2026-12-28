import type { SimCloudFrontBehavior } from "../behaviour/sim-cloud-front-behavior.js";
import type { SimCloudFrontDistribution } from "../distribution/sim-cloudfront-distribution.js";
import { assertDefined } from "../../../util/type-guard/defined.js";
import { SimCloudFrontPathPattern } from "./sim-cloudfront-path-pattern.js";

/**
 * Selects the appropriate sim CloudFront Behavior within a sim CloudFront
 * Distribution for a request.
 */
export class SimCloudFrontBehaviorResolver {
  /**
   * Resolve the Behavior in the selected Distribution which serves this
   * request.
   *
   * CloudFront compares the path with each path pattern in the order the
   * Behaviors are listed, and the first match serves the request. The default
   * Behavior serves a request no pattern matched.
   *
   * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html
   */
  resolve(
    request: Request,
    simDistribution: SimCloudFrontDistribution,
  ): SimCloudFrontBehavior {
    const url = new URL(request.url);
    const requestPath = url.pathname;

    const explicitMatch = simDistribution.behaviors.find((behaviour) =>
      this.behaviourMatchesPath(behaviour, requestPath),
    );

    if (explicitMatch !== undefined) {
      return explicitMatch;
    }

    const defaultBehaviour = simDistribution.behaviors.find((behaviour) =>
      this.isDefaultBehaviour(behaviour),
    );

    assertDefined(
      defaultBehaviour,
      `Default CloudFront Behavior for Distribution ${simDistribution.distributionId}`,
    );

    return defaultBehaviour;
  }

  private behaviourMatchesPath(
    behaviour: SimCloudFrontBehavior,
    requestPath: string,
  ): boolean {
    if (this.isDefaultBehaviour(behaviour)) {
      return false;
    }

    const pathPattern = behaviour.pathPattern;
    assertDefined(pathPattern, "CloudFront Behavior path pattern");

    const cloudFrontPathPattern = new SimCloudFrontPathPattern({ pathPattern });
    return cloudFrontPathPattern.matches(requestPath);
  }

  private isDefaultBehaviour(behaviour: SimCloudFrontBehavior): boolean {
    return behaviour.pathPattern === undefined;
  }
}
