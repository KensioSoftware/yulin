import type { SimClock } from "../../../util/clock/sim-clock.js";
import { SimHttpApiHttpTarget } from "../api/integration/sim-http-api-http-target.js";
import type { SimHttpApiIntegrationTarget } from "../api/integration/sim-http-api-integration.js";
import { SimApiGatewayV2ErrorResponse } from "./sim-api-gateway-v2-error-response.js";
import type { SimApiGatewayV2Router } from "./sim-api-gateway-v2-router.js";
import { simHttpApiMayNotInvoke } from "./sim-http-api-may-invoke.js";
import { SimHttpApiHttpProxy } from "./sim-http-api-http-proxy.js";
import type { SimHttpApiIntegrationInvocationInput } from "./sim-http-api-integration-input.js";
import { SimHttpApiIntegrationPayload } from "./sim-http-api-integration-payload.js";
import {
  type SimHttpApiIntegrationOutcome,
  simHttpApiIntegrationFailure,
} from "./sim-http-api-integration-outcome.js";

interface SimHttpApiIntegrationInvocationProperties {
  readonly router: SimApiGatewayV2Router;
  /** Clock the invocation event is stamped with. */
  readonly clock: SimClock;
}

/**
 * Sends a request to whatever is behind the matched route's integration, and
 * turns what comes back into the HTTP response.
 *
 * An HTTP proxy integration is forwarded by `SimHttpApiHttpProxy`. A Lambda
 * proxy integration is invoked here.
 *
 * Whether the API may invoke the function is asked first, and is the API's own
 * question rather than the client's: the client's was already answered by the
 * route's authorization. A function that is not there, one the API may not
 * invoke, and one that failed are the same 500, as they are on real AWS.
 */
export class SimHttpApiIntegrationInvocation {
  private readonly router: SimApiGatewayV2Router;
  private readonly payload: SimHttpApiIntegrationPayload;
  private readonly httpProxy: SimHttpApiHttpProxy;
  private readonly errorResponse = new SimApiGatewayV2ErrorResponse();

  constructor(properties: SimHttpApiIntegrationInvocationProperties) {
    this.router = properties.router;
    this.payload = new SimHttpApiIntegrationPayload({
      clock: properties.clock,
    });
    this.httpProxy = new SimHttpApiHttpProxy(properties.router.simAws);
  }

  /**
   * Invoke the integration for one authorized request.
   */
  async invoke(
    input: SimHttpApiIntegrationInvocationInput,
  ): Promise<SimHttpApiIntegrationOutcome> {
    const { target } = input.match.integration;

    if (target instanceof SimHttpApiHttpTarget) {
      return await this.httpProxy.forward(target, input);
    }

    return await this.invokeFunction(target, input);
  }

  private async invokeFunction(
    lambdaUri: SimHttpApiIntegrationTarget,
    input: SimHttpApiIntegrationInvocationInput,
  ): Promise<SimHttpApiIntegrationOutcome> {
    const target = this.router.functionFor(lambdaUri);

    if (target === undefined || simHttpApiMayNotInvoke(input, target)) {
      // The integration names a function that is not there, or one that
      // granted the API nothing. Real API Gateway discovers both only when it
      // tries to invoke, answers 500, and leaves the reason in its own logs.
      return this.failed("The integration could not be invoked");
    }

    let result: unknown;

    try {
      result = await target.simFunction.invoke(
        await this.payload.event(input),
        target.resource.arn,
      );
    } catch (error) {
      // Real API Gateway reports an unhandled integration error as a 500, with
      // the error itself only visible in the function's logs. Reading the
      // request body can fail the same way, so building the event is inside
      // this too.
      return this.failed(error);
    }

    return { ...this.answered(input, result), lambdaInvokeStatus: 200 };
  }

  /**
   * The outcome of an invocation Lambda answered, whatever the handler then
   * returned. A result the payload format cannot read is a 500.
   */
  private answered(
    input: SimHttpApiIntegrationInvocationInput,
    result: unknown,
  ): SimHttpApiIntegrationOutcome {
    try {
      const response = this.payload.response(input, result);

      return { response, integrationStatus: response.status };
    } catch (error) {
      return this.failed(error);
    }
  }

  /** The 500 answered whenever a handler gave the endpoint no response. */
  private failed(error: unknown): SimHttpApiIntegrationOutcome {
    return simHttpApiIntegrationFailure(
      this.errorResponse.internalServerError(),
      error,
    );
  }
}
