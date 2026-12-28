import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimHttpApiServing } from "../sim-http-api-serving.js";
import { SimHttpApiPayload1EventBuilder } from "../payload-1/sim-http-api-payload-1-event-builder.js";
import type { SimHttpApiPayload1RequestContext } from "../payload-1/sim-http-api-payload-1-event.type.js";

/**
 * The event a payload format 1.0 Lambda `REQUEST` authorizer is invoked with.
 *
 * These are the members of AWS's own example of this event. It carries no
 * body, no multi-value maps and no `authorizer` block, and its maps are empty
 * where an integration's event has `null`.
 */
export interface SimHttpApiPayload1AuthorizerEvent {
  version: "1.0";
  type: "REQUEST";
  /**
   * The route the request matched, as an `execute-api` ARN. The policy the
   * function answers with is evaluated against this same ARN.
   */
  methodArn: string;
  /** The identity source values, joined with commas. */
  identitySource: string;
  /** The same value as `identitySource`. */
  authorizationToken: string;
  resource: string;
  path: string;
  httpMethod: string;
  headers: Record<string, string>;
  queryStringParameters: Record<string, string>;
  pathParameters: Record<string, string>;
  stageVariables: Record<string, string>;
  requestContext: Omit<SimHttpApiPayload1RequestContext, "authorizer">;
}

interface SimHttpApiPayload1AuthorizerEventInput {
  readonly request: Request;
  readonly serving: SimHttpApiServing;
  readonly routeArn: string;
  readonly identitySource: readonly string[];
}

/**
 * Builds the payload format 1.0 event of a Lambda `REQUEST` authorizer.
 */
export class SimHttpApiPayload1AuthorizerEventBuilder {
  readonly #eventBuilder: SimHttpApiPayload1EventBuilder;

  constructor(properties: { readonly clock: SimClock }) {
    this.#eventBuilder = new SimHttpApiPayload1EventBuilder(properties);
  }

  /**
   * Build the authorizer event for one request.
   */
  async build(
    input: SimHttpApiPayload1AuthorizerEventInput,
  ): Promise<SimHttpApiPayload1AuthorizerEvent> {
    // The request is cloned because reading it consumes its body, and the
    // integration behind the route has still to read it.
    const event = await this.#eventBuilder.build(
      input.request.clone(),
      input.serving,
    );
    const { authorizer: _authorizer, ...requestContext } = event.requestContext;
    const identitySource = input.identitySource.join(",");

    return {
      version: event.version,
      type: "REQUEST",
      methodArn: input.routeArn,
      identitySource,
      authorizationToken: identitySource,
      resource: event.resource,
      path: event.path,
      httpMethod: event.httpMethod,
      headers: event.headers ?? {},
      queryStringParameters: event.queryStringParameters ?? {},
      pathParameters: event.pathParameters ?? {},
      stageVariables: event.stageVariables ?? {},
      requestContext,
    };
  }
}
