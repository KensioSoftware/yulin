import { simAwsRequestHostname } from "../../../../serve/http/url/sim-aws-request-hostname.js";
import { simCfForwardedViewerIp } from "../../controller/edge-headers/sim-cf-forwarded-request.js";
import type { LambdaAtEdge } from "../../typings/lambda-at-edge.namespace.js";
import { edgeRequestBody } from "./sim-lambda-edge-body.js";
import { continuedRequest } from "./sim-lambda-edge-continued-request.js";
import { edgeOriginDomainName } from "./sim-lambda-edge-origin.js";
import { toEdgeHeaders } from "./sim-lambda-edge-headers.js";

/**
 * Converts a Fetch API Request into the Lambda@Edge request shape, and a
 * handler's request back again. `SimLambdaEdgeResponseAdapter` does the same
 * for a response.
 */
export class SimLambdaEdgeRequestAdapter {
  /**
   * Convert a Node fetch Request into the Lambda@Edge request shape.
   *
   * The body is read only when the association asked for it, because
   * CloudFront sends one only where `IncludeBody` is set and reading it here
   * would otherwise consume a stream nothing wants.
   */
  async toEdgeRequest(
    request: Request,
    includeBody: boolean,
    clientIp: string,
  ): Promise<LambdaAtEdge.Request> {
    const { pathname, search } = new URL(request.url);

    return {
      clientIp,
      method: request.method,
      uri: pathname,
      querystring: search.slice(1),
      headers: this.viewerEdgeHeaders(request),
      ...(includeBody && { body: await edgeRequestBody(request) }),
    };
  }

  /**
   * Convert a Node fetch Request into the shape an origin event carries.
   *
   * The Origin the request is on its way to travels with it, and the host is
   * the Origin's domain name rather than the one the viewer used. CloudFront
   * has picked an Origin by this point and states the host it is about to send
   * the request to.
   */
  async toOriginEdgeRequest(
    request: Request,
    includeBody: boolean,
    origin: LambdaAtEdge.Origin,
  ): Promise<LambdaAtEdge.OriginRequest> {
    const edgeRequest = await this.toEdgeRequest(
      request,
      includeBody,
      simCfForwardedViewerIp(request),
    );

    return {
      ...edgeRequest,
      headers: {
        ...edgeRequest.headers,
        host: [{ key: "Host", value: edgeOriginDomainName(origin) }],
      },
      origin,
    };
  }

  /**
   * Convert a handler's request back into a Node fetch Request.
   */
  fromEdgeRequest(
    edgeRequest: LambdaAtEdge.Request,
    originalRequest: Request,
  ): Request {
    return continuedRequest(edgeRequest, originalRequest);
  }

  /**
   * Request headers as the edge function sees them, with the host CloudFront
   * presents.
   *
   * A request served on localhost arrives with the Yulin-local host, and the
   * function is told the Distribution domain name or alternate domain name the
   * viewer used, as it would be on AWS.
   */
  private viewerEdgeHeaders(request: Request): LambdaAtEdge.Headers {
    const headers = toEdgeHeaders(request.headers);
    headers["host"] = [{ key: "Host", value: simAwsRequestHostname(request) }];

    return headers;
  }
}
