import { SimPayload1EventBuilder } from "../../../../serve/payload-1/sim-payload-1-event-builder.js";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimHttpApiAdmitted } from "../../api/authorizer/sim-http-api-authorization.js";
import type { SimHttpApiServing } from "../sim-http-api-serving.js";
import type {
  SimHttpApiPayload1Authorizer,
  SimHttpApiPayload1Event,
} from "./sim-http-api-payload-1-event.type.js";

interface SimHttpApiPayload1EventBuilderProperties {
  /** Clock stamping the event's requestContext time. */
  readonly clock: SimClock;
}

/**
 * Builds the payload format 1.0 event an HTTP API sends.
 *
 * The request itself is read the way a REST API's event reads it. What an HTTP
 * API says differently is stated here: the version, the route in place of a
 * resource, the domain the request arrived on and the authorizer block.
 *
 * `path` is the request path in full. Payload format 2.0 drops the base path
 * of an API mapping from `rawPath`, and AWS documents `path` as keeping it.
 */
export class SimHttpApiPayload1EventBuilder {
  readonly #eventBuilder: SimPayload1EventBuilder;

  constructor(properties: SimHttpApiPayload1EventBuilderProperties) {
    this.#eventBuilder = new SimPayload1EventBuilder(properties);
  }

  /**
   * Build the event for one request to a route.
   */
  async build(
    request: Request,
    serving: SimHttpApiServing,
    authorization = new SimHttpApiAdmitted(),
  ): Promise<SimHttpApiPayload1Event> {
    const { api, match, domainName, requestId } = serving;
    const { requestContext, ...event } = await this.#eventBuilder.build(
      request,
      {
        apiId: api.apiId,
        accountId: api.accountRegionScope.accountId,
        domainName,
        stage: match.stage.stageName,
        resourceId: "",
        resourcePath: match.route.key.resourcePath,
        httpMethod: request.method,
        pathParameters: match.pathParameters.toRecord(),
        stageVariables: match.stage.stageVariables,
      },
      { caller: authorization.caller },
    );
    const {
      apiKey: _apiKey,
      apiKeyId: _apiKeyId,
      ...identity
    } = requestContext.identity;

    return {
      version: "1.0",
      ...event,
      requestContext: {
        ...requestContext,
        ...(requestId !== undefined && {
          requestId,
          extendedRequestId: requestId,
        }),
        domainPrefix: domainName.split(".", 1).join(""),
        identity,
        authorizer: payload1Authorizer(authorization),
        resourceId: null,
      },
    };
  }
}

/**
 * The authorizer block, from whichever kind of authorizer admitted the caller.
 */
function payload1Authorizer(
  authorization: SimHttpApiAdmitted,
): SimHttpApiPayload1Authorizer {
  const { jwt, lambda, principalId } = authorization;

  if (lambda !== undefined) {
    return { ...lambda, ...(principalId !== undefined && { principalId }) };
  }

  return { claims: jwt?.claims ?? null, scopes: jwt?.scopes ?? null };
}
