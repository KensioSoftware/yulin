import type { SimCloudFrontControllerDependencies } from "./dependency/sim-cf-controller-dependency.js";
import { simCfCacheStatusResponse } from "../cache/sim-cf-cache-status.js";
import { simCfRequestEdge } from "../cache/sim-cf-edge.js";
import type { SimCfReceivedRequest } from "./sim-cf-received-request.js";
import { simCfDescribedRequest } from "./edge-headers/sim-cf-described-request.js";
import { simCfForwardedRequest } from "./edge-headers/sim-cf-forwarded-request.js";
import { makeSimCfRequestId } from "./edge-headers/sim-cf-request-id.js";
import { simCfServedResponse } from "./edge-headers/sim-cf-served-response.js";
import { simCfDisabledResponse } from "./refusal/sim-cf-request-refusal.js";

/**
 * Runs a single simulated CloudFront request through its lifecycle:
 * read the edge it arrived at, route to a Distribution, put the request
 * through the Distribution's web ACL, apply the default root object, resolve
 * the matching Behavior, refuse a method it does not allow, run viewer-request
 * hooks, write the headers CloudFront adds, answer from that edge's
 * cache or from the Origin, say which of the two answered in `X-Cache`, apply
 * the Behavior's response headers policy, then run viewer-response hooks where
 * the Origin did not answer with an error.
 *
 * A viewer hook is a CloudFront Function or a Lambda@Edge function. A Behavior
 * carries at most one of the two kinds at the viewer events, which
 * `SimCfEdgeAssociationValidator` refuses to configure otherwise. The two
 * applicators below run one after the other and only one of them acts.
 *
 * This is the request-processing core, kept separate from the service
 * controller so the controller stays a thin adapter to the shared
 * service-controller interface and this class stays focused on the ordered
 * pipeline itself.
 */
export class SimCloudFrontRequestPipeline {
  constructor(private readonly stages: SimCloudFrontControllerDependencies) {}

  /**
   * Process one incoming request and produce the response the caller sees.
   */
  async handle(request: Request, viewerIp: string): Promise<Response> {
    // The edge is read first and its header taken off the request. A web ACL
    // rule, an edge function and the Origin therefore never see an instruction
    // that was addressed to the simulator.
    const edge = simCfRequestEdge(request);
    const route = this.stages.distroRouter.routeForRequest(edge.request);

    if (route === undefined) {
      return new Response("Suitable sim CloudFront Distribution not found", {
        status: 404,
      });
    }

    const viewer = { ip: viewerIp, requestId: makeSimCfRequestId() };
    const response = route.distribution.enabled
      ? await this.serve({ ...route, ...edge, viewer })
      : simCfDisabledResponse();

    return simCfServedResponse(response, route.distribution, viewer);
  }

  /**
   * Take a request through the stages of the Distribution it was routed to.
   */
  private async serve(received: SimCfReceivedRequest): Promise<Response> {
    const { cloudFront, distribution: distro, edgeId, viewer } = received;

    // Put the request through the web ACL and the Behavior's allowed methods.
    // A request either one refuses is answered at the edge, before an edge
    // function or the Origin sees it.
    const admitted = await this.stages.admissionStage.admit(received);
    if (admitted instanceof Response) {
      return admitted;
    }

    const { behaviour } = admitted;
    let requestReference = admitted.request;

    // Handle viewer-request Lambda@Edge, if any. A handler answers with the
    // request to send to the Origin or with a response of its own, the same
    // two outcomes a CloudFront Function has.
    const edgeResult = await this.stages.edgeApplicator.applyViewerRequest(
      requestReference,
      distro,
      behaviour,
      viewer.ip,
    );
    if (edgeResult instanceof Response) {
      return simCfCacheStatusResponse(edgeResult, "LambdaGeneratedResponse");
    }
    requestReference = edgeResult;

    // Write the CloudFront headers the Behavior's policies name. A CloudFront
    // Function reads them at the viewer-request event. Lambda@Edge reads them
    // at the origin events only.
    requestReference = simCfDescribedRequest(
      requestReference,
      behaviour,
      cloudFront.behaviorPolicies,
      viewer,
    );

    // Handle viewer-request CFF, if any.
    // A viewer-request CFF can either rewrite the Request that continues to the
    // Origin or short-circuit the request by returning a Response.
    const cffResult = await this.stages.cffApplicator.applyViewerRequest(
      cloudFront,
      requestReference,
      behaviour,
      viewer.ip,
    );
    if (cffResult instanceof Response) {
      return simCfCacheStatusResponse(cffResult, "FunctionGeneratedResponse");
    }
    requestReference = cffResult;

    // Answer from this edge's cache where it holds the key, and from the Origin
    // where it does not. An expired key is revalidated. A miss runs the
    // origin-request and origin-response Lambda@Edge functions either side of
    // the fetch, has an Origin error replaced with the Distribution's custom
    // error page, and is stored.
    const content = await this.stages.contentStage.serve({
      request: simCfForwardedRequest(requestReference, distro, viewer),
      cloudFront,
      distribution: distro,
      behaviour,
      edgeId,
    });

    // Say what answered, as CloudFront says it. A
    // hit already carries the `Age` the cache measured. Both go on ahead of the
    // response headers policy and the viewer-response event. A policy can take
    // either off, and a viewer-response function sees them.
    const served = simCfCacheStatusResponse(
      content.response,
      content.cacheStatus,
    );

    // Apply the Behavior's response headers policy, if it names one. CloudFront
    // does this after the response leaves the cache and before the
    // viewer-response event, so the custom error page above carries the
    // policy's headers and a viewer-response function that runs sees them.
    const response = this.stages.responseHeadersApplicator.apply(
      cloudFront,
      requestReference,
      served,
      behaviour,
    );

    // CloudFront runs no viewer-response function when the Origin answered
    // 400 or higher, for either kind of function. The status that decides it
    // is the one the Origin returned, or the one it returned when the cache
    // entry being served was stored. Neither a custom error response carrying
    // `ResponseCode: 200` nor an origin-response function that replaced the
    // status brings the function back.
    if (content.originStatus >= 400) {
      return response;
    }

    // Handle viewer-response CFF, if any.
    // A viewer-response CFF can inspect the original request and replace or
    // modify the Origin response before it is returned to the caller.
    const cffResponse = await this.stages.cffApplicator.applyViewerResponse(
      cloudFront,
      requestReference,
      response,
      behaviour,
      viewer.ip,
    );

    // Handle viewer-response Lambda@Edge, if any.
    return await this.stages.edgeApplicator.applyViewerResponse(
      requestReference,
      cffResponse,
      distro,
      behaviour,
      viewer.ip,
    );
  }
}
