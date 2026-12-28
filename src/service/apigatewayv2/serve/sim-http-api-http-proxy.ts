import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimHttpApiHttpTarget } from "../api/integration/sim-http-api-http-target.js";
import { SimApiGatewayV2ErrorResponse } from "./sim-api-gateway-v2-error-response.js";
import { stripSimHttpApiConnectionHeaders } from "./sim-http-api-connection-headers.js";
import { forwardSimHttpApiRequestDeeper } from "./sim-http-api-http-proxy-depth.js";
import { simHttpApiHttpProxyRequest } from "./sim-http-api-http-proxy-request.js";
import type { SimHttpApiIntegrationInvocationInput } from "./sim-http-api-integration-input.js";
import {
  type SimHttpApiIntegrationOutcome,
  simHttpApiIntegrationFailure,
} from "./sim-http-api-integration-outcome.js";

/**
 * Forwards a request to the endpoint behind an HTTP proxy integration, and
 * returns what the endpoint answered.
 *
 * The endpoint is reached in process, through the entry point every simulated
 * hostname is served by. Simulated Route53 resolves the hostname, and one it
 * does not resolve is answered with a 503. No request leaves the simulation.
 */
export class SimHttpApiHttpProxy {
  readonly #simAws: SimAws;
  readonly #errorResponse = new SimApiGatewayV2ErrorResponse();
  #http: SimAwsHttp | undefined;

  constructor(simAws: SimAws) {
    this.#simAws = simAws;
  }

  /**
   * Forward one authorized request.
   */
  async forward(
    target: SimHttpApiHttpTarget,
    input: SimHttpApiIntegrationInvocationInput,
  ): Promise<SimHttpApiIntegrationOutcome> {
    try {
      const response = await this.#fetch(
        simHttpApiHttpProxyRequest(target, input),
      );

      stripSimHttpApiConnectionHeaders(response.headers);

      return { response, integrationStatus: response.status };
    } catch (error) {
      return simHttpApiIntegrationFailure(
        this.#errorResponse.serviceUnavailable(),
        error,
      );
    }
  }

  async #fetch(request: Request): Promise<Response> {
    const { hostname } = new URL(request.url);

    if (!this.#serves(hostname)) {
      throw new Error(
        `The integration endpoint ${hostname} is not a host this simulation ` +
          `serves`,
      );
    }

    // Made on first use, because making one builds every service's controller.
    const http = (this.#http ??= new SimAwsHttp({ simAws: this.#simAws }));

    return await forwardSimHttpApiRequestDeeper(
      async () => await http.handleRequest(request),
    );
  }

  #serves(hostname: string): boolean {
    return this.#simAws.route53().resolveHttpHost(hostname) !== undefined;
  }
}
