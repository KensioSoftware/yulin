import { SimPayload1ResponseBuilder } from "../../../serve/payload-1/sim-payload-1-response-builder.js";
import { SimPayload2EventBuilder } from "../../../serve/payload-2/sim-payload-2-event-builder.js";
import type { SimPayload2Event } from "../../../serve/payload-2/sim-payload-2-event.type.js";
import { SimPayload2ResponseBuilder } from "../../../serve/payload-2/sim-payload-2-response-builder.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import { SimHttpApiPayload1EventBuilder } from "./payload-1/sim-http-api-payload-1-event-builder.js";
import type { SimHttpApiPayload1Event } from "./payload-1/sim-http-api-payload-1-event.type.js";
import { simHttpApiEndpoint } from "./sim-http-api-endpoint.js";
import type { SimHttpApiIntegrationInvocationInput } from "./sim-http-api-integration-input.js";

/**
 * What passes between an HTTP API and the function behind an integration, in
 * whichever payload format the integration asks for.
 */
export class SimHttpApiIntegrationPayload {
  private readonly eventBuilder: SimPayload2EventBuilder;
  private readonly responseBuilder = new SimPayload2ResponseBuilder();
  private readonly payload1EventBuilder: SimHttpApiPayload1EventBuilder;
  private readonly payload1ResponseBuilder = new SimPayload1ResponseBuilder();

  /** The clock is the one an event is stamped with. */
  constructor(properties: { readonly clock: SimClock }) {
    this.eventBuilder = new SimPayload2EventBuilder(properties);
    this.payload1EventBuilder = new SimHttpApiPayload1EventBuilder(properties);
  }

  /** The event, in the payload format the integration asks for. */
  async event(
    input: SimHttpApiIntegrationInvocationInput,
  ): Promise<SimHttpApiPayload1Event | SimPayload2Event> {
    const { match, request, authorization } = input;

    if (match.integration.payloadFormatVersion === "1.0") {
      return await this.payload1EventBuilder.build(
        request,
        input,
        authorization,
      );
    }

    return await this.eventBuilder.build(request, simHttpApiEndpoint(input), {
      jwt: authorization.jwt,
      caller: authorization.caller,
      lambda: authorization.lambda,
    });
  }

  /**
   * The response a handler's result makes. Payload format 1.0 has one shape,
   * and a result without a status code is one the endpoint cannot read.
   */
  response(
    input: SimHttpApiIntegrationInvocationInput,
    result: unknown,
  ): Response {
    if (input.match.integration.payloadFormatVersion === "2.0") {
      return this.responseBuilder.build(result);
    }

    if (!this.payload1ResponseBuilder.isStructuredResult(result)) {
      throw new Error(
        "The response from the Lambda function doesn't match the format " +
          "that API Gateway expects",
      );
    }

    return this.payload1ResponseBuilder.build(result);
  }
}
