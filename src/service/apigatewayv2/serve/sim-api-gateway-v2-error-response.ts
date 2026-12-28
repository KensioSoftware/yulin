import { randomUUID } from "node:crypto";

/**
 * The error responses an HTTP API endpoint returns itself, before or instead
 * of an integration producing one.
 *
 * Real API Gateway answers these with a small JSON document rather than the
 * handler's output. The field is lower-case `message`, which is what an HTTP
 * API uses; a Lambda Function URL uses `Message` for the same thing, so the
 * two are not interchangeable and client code reading one of them sees here
 * what it would see on AWS.
 */
export class SimApiGatewayV2ErrorResponse {
  /**
   * The route's authorizer did not accept the request.
   *
   * Everything from a missing token to a claim that does not hold answers this
   * one status and body, so a client learns that its token was not accepted
   * and nothing about which check it failed. The `www-authenticate` header
   * names the scheme, and carries a description only for the one case AWS
   * publishes one for.
   */
  unauthorized(errorDescription?: string): Response {
    return this.jsonResponse(401, "Unauthorized", {
      "www-authenticate": this.bearerChallenge(errorDescription),
    });
  }

  /**
   * Nothing at this API serves the request: no such API, or no route, or no
   * stage to serve it from.
   */
  notFound(): Response {
    return this.jsonResponse(404, "Not Found");
  }

  /**
   * The route asks for a scope the accepted token does not claim, or IAM
   * denied the caller `execute-api:Invoke` on the `AWS_IAM` route being
   * called.
   *
   * AWS publishes neither the status nor the body for any of these, so both
   * are what the endpoint was observed to answer rather than something
   * documented.
   */
  forbidden(): Response {
    return this.jsonResponse(403, "Forbidden");
  }

  /**
   * The request carried a `Host` the API neither generated nor has mapped.
   *
   * This is the same status and body as any other 403, and it carries the two
   * headers that tell it apart from CloudFront's own refusal to reach an
   * origin: API Gateway answers with `x-amzn-errortype` and `x-amzn-requestid`,
   * while CloudFront answers with `apigw-requestid`. Both were observed
   * against real AWS rather than published.
   */
  forbiddenHost(): Response {
    return this.jsonResponse(403, "Forbidden", {
      "x-amzn-errortype": "ForbiddenException",
      "x-amzn-requestid": randomUUID(),
    });
  }

  /**
   * The route's throttle had no token left for the request.
   *
   * The stage's `DefaultRouteSettings` and `RouteSettings` set the rate and
   * the burst each route is served at, and every client of a route draws on
   * the one bucket. A client can be refused over traffic it did not send.
   */
  tooManyRequests(): Response {
    return this.jsonResponse(429, "Too Many Requests");
  }

  /**
   * The integration failed to handle the request.
   */
  internalServerError(): Response {
    return this.jsonResponse(500, "Internal Server Error");
  }

  /**
   * The endpoint behind an HTTP proxy integration could not be reached.
   *
   * AWS does not publish what it answers here. Both the status and the body
   * are inferred.
   */
  serviceUnavailable(): Response {
    return this.jsonResponse(503, "Service Unavailable");
  }

  /**
   * The `www-authenticate` value a refused token gets back.
   *
   * Only the description AWS publishes is ever sent, and every other refusal
   * names the scheme and nothing else, rather than inventing wording. AWS does
   * not publish how it lays the parameters out around that description, so
   * they are comma-separated as RFC 6750 writes them.
   */
  private bearerChallenge(errorDescription?: string): string {
    if (errorDescription === undefined) {
      return "Bearer";
    }

    return `Bearer error="invalid_token", error_description="${errorDescription}"`;
  }

  private jsonResponse(
    status: number,
    message: string,
    headers: Record<string, string> = {},
  ): Response {
    return Response.json(
      { message },
      {
        status,
        headers: { "content-type": "application/json", ...headers },
      },
    );
  }
}
