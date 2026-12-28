import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCloudFrontRegistry } from "../../registry/sim-cloud-front-registry.js";
import type { SimCloudFrontDistroRouter } from "../../router/sim-cloud-front-distro-router.js";
import { SimCloudFrontDistroRouter as DefaultSimCloudFrontDistroRouter } from "../../router/sim-cloud-front-distro-router.js";
import type { SimCloudFrontBehaviorResolver } from "../../resolver/sim-cloud-front-behavior-resolver.js";
import { SimCloudFrontBehaviorResolver as DefaultSimCloudFrontBehaviorResolver } from "../../resolver/sim-cloud-front-behavior-resolver.js";
import { SimCffApplicator } from "../cff/sim-cff-applicator.js";
import { SimLambdaEdgeApplicator } from "../edge/sim-lambda-edge-applicator.js";
import { SimLambdaEdgeOriginApplicator } from "../edge/sim-lambda-edge-origin-applicator.js";
import { SimAwsCfEdgeFunctions } from "../../edge/sim-aws-cf-edge-functions.js";
import { SimCloudFrontOriginFetcher } from "../origin/sim-cloudfront-origin-fetcher.js";
import { SimCfOriginStage } from "../origin/sim-cf-origin-stage.js";
import { SimCfCacheFiller } from "../content/sim-cf-cache-filler.js";
import { SimCfContentKeeper } from "../content/sim-cf-content-keeper.js";
import { SimCfContentStage } from "../content/sim-cf-content-stage.js";
import { SimCfCustomErrorResponder } from "../error/sim-cf-custom-error-responder.js";
import { SimCfResponseHeadersApplicator } from "../response-headers/sim-cf-response-headers-applicator.js";
import { SimCfAdmissionStage } from "../refusal/sim-cf-admission-stage.js";
import { SimCfWebAclGuard } from "../web-acl/sim-cf-web-acl-guard.js";
import { makeSimCfWebAclResolver } from "../../web-acl/sim-cf-web-acl-resolver.factory.js";

export interface SimCloudFrontServiceControllerProperties {
  readonly simAws?: SimAws;
  readonly cloudFrontRegistry?: SimCloudFrontRegistry;
  readonly distroRouter?: SimCloudFrontDistroRouter;
  readonly webAclGuard?: SimCfWebAclGuard;
  readonly behaviourResolver?: SimCloudFrontBehaviorResolver;
  readonly cffApplicator?: SimCffApplicator;
  readonly edgeApplicator?: SimLambdaEdgeApplicator;
  readonly edgeOriginApplicator?: SimLambdaEdgeOriginApplicator;
  readonly originFetcher?: SimCloudFrontOriginFetcher;
  readonly customErrorResponder?: SimCfCustomErrorResponder;
  readonly responseHeadersApplicator?: SimCfResponseHeadersApplicator;
}

export interface SimCloudFrontControllerDependencies {
  readonly distroRouter: SimCloudFrontDistroRouter;
  readonly admissionStage: SimCfAdmissionStage;
  readonly cffApplicator: SimCffApplicator;
  readonly edgeApplicator: SimLambdaEdgeApplicator;
  readonly contentStage: SimCfContentStage;
  readonly responseHeadersApplicator: SimCfResponseHeadersApplicator;
}

/**
 * Builds the collaborators used by the CloudFront service controller.
 */
export class SimCloudFrontControllerDependenciesFactory {
  /**
   * Build controller dependencies from optional constructor props.
   */
  make(
    properties: SimCloudFrontServiceControllerProperties = {},
  ): SimCloudFrontControllerDependencies {
    const simAws = properties.simAws ?? new SimAws();
    const cloudFrontRegistry =
      properties.cloudFrontRegistry ?? simAws.serviceFactory.cloudFrontRegistry;

    // The custom error responder fetches its response page through the same
    // Behavior resolution and Origin fetching as any other request, so it is
    // built from whichever of those the caller supplied.
    const behaviourResolver =
      properties.behaviourResolver ??
      new DefaultSimCloudFrontBehaviorResolver();
    const originFetcher =
      properties.originFetcher ?? new SimCloudFrontOriginFetcher();
    const edgeFunctions = new SimAwsCfEdgeFunctions(simAws);

    // A request the web ACL blocks with WAF's default 403 gets the same custom
    // error response an Origin's 403 would, so the one responder serves both.
    const customErrorResponder =
      properties.customErrorResponder ??
      new SimCfCustomErrorResponder({ behaviourResolver, originFetcher });

    const originStage = new SimCfOriginStage(
      originFetcher,
      properties.edgeOriginApplicator ??
        new SimLambdaEdgeOriginApplicator({ edgeFunctions }),
    );

    return {
      distroRouter:
        properties.distroRouter ??
        new DefaultSimCloudFrontDistroRouter({
          simAws,
          cloudFrontRegistry,
        }),
      admissionStage: new SimCfAdmissionStage(
        properties.webAclGuard ??
          new SimCfWebAclGuard(
            makeSimCfWebAclResolver(simAws),
            customErrorResponder,
          ),
        behaviourResolver,
        customErrorResponder,
      ),
      cffApplicator: properties.cffApplicator ?? new SimCffApplicator(),
      edgeApplicator:
        properties.edgeApplicator ??
        new SimLambdaEdgeApplicator({ edgeFunctions }),
      contentStage: new SimCfContentStage(
        new SimCfCacheFiller(
          originStage,
          new SimCfContentKeeper(customErrorResponder),
        ),
      ),
      responseHeadersApplicator:
        properties.responseHeadersApplicator ??
        new SimCfResponseHeadersApplicator(),
    };
  }
}
