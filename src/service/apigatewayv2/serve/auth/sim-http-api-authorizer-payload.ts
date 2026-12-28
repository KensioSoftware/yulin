import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimHttpApiRequestAuthorizer } from "../../api/authorizer/sim-http-api-request-authorizer.js";
import { simHttpApiEndpoint } from "../sim-http-api-endpoint.js";
import {
  type SimHttpApiAuthorizerEvent,
  SimHttpApiAuthorizerEventBuilder,
} from "./sim-http-api-authorizer-event.js";
import {
  type SimHttpApiPayload1AuthorizerEvent,
  SimHttpApiPayload1AuthorizerEventBuilder,
} from "./sim-http-api-payload-1-authorizer-event.js";
import type { SimHttpApiRouteAuthorizeInput } from "./sim-http-api-route-authorize-input.js";

/**
 * Builds the event an authorizer's function is invoked with, in whichever
 * payload format the authorizer asks for.
 */
export class SimHttpApiAuthorizerPayload {
  private readonly eventBuilder: SimHttpApiAuthorizerEventBuilder;
  private readonly payload1EventBuilder: SimHttpApiPayload1AuthorizerEventBuilder;

  /** The clock is the one an event is stamped with. */
  constructor(properties: { readonly clock: SimClock }) {
    this.eventBuilder = new SimHttpApiAuthorizerEventBuilder(properties);
    this.payload1EventBuilder = new SimHttpApiPayload1AuthorizerEventBuilder(
      properties,
    );
  }

  /** The event, in the payload format the authorizer asks for. */
  async event(
    input: SimHttpApiRouteAuthorizeInput,
    authorizer: SimHttpApiRequestAuthorizer,
    routeArn: string,
    identitySource: readonly string[],
  ): Promise<SimHttpApiAuthorizerEvent | SimHttpApiPayload1AuthorizerEvent> {
    const { request } = input;

    if (authorizer.payloadFormatVersion === "1.0") {
      return await this.payload1EventBuilder.build({
        request,
        serving: input,
        routeArn,
        identitySource,
      });
    }

    return await this.eventBuilder.build({
      request,
      endpoint: simHttpApiEndpoint(input),
      routeArn,
      identitySource,
    });
  }
}
