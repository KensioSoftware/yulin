import {
  assertObjectMatches,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";
import type { SimHttpApi } from "../api/sim-http-api.js";
import type { SimHttpApiPayload1AuthorizerEvent } from "./auth/sim-http-api-payload-1-authorizer-event.js";
import type { SimHttpApiPayload1Event } from "./payload-1/sim-http-api-payload-1-event.type.js";

describe("A sim HTTP API Lambda authorizer taking payload format 1.0", () => {
  /** What an authorizer written for the format answers. */
  function policy(
    effect: "Allow" | "Deny",
    event: SimHttpApiPayload1AuthorizerEvent,
    context: Record<string, unknown> = {},
  ): unknown {
    return {
      principalId: "customer-7",
      policyDocument: {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: effect,
            Action: "execute-api:Invoke",
            Resource: event.methodArn,
          },
        ],
      },
      context,
    };
  }

  /** An API whose one route is decided by an authorizer. */
  async function protectedApi(
    simAws: SimAws,
    authorizer: (event: SimHttpApiPayload1AuthorizerEvent) => unknown,
    payloadFormatVersion: "1.0" | "2.0" = "1.0",
  ): Promise<SimHttpApi> {
    return await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["GET /orders/{orderId}"],
        handler: (event: unknown) => ({
          statusCode: 200,
          body: JSON.stringify(event),
        }),
        payloadFormatVersion,
        requestAuthorizer: {
          functionName: "session-authorizer",
          handler: (event) =>
            authorizer(event as unknown as SimHttpApiPayload1AuthorizerEvent),
          payloadFormatVersion: "1.0",
          identitySource: [
            "$request.header.authorization",
            "$request.querystring.tenant",
          ],
          enableSimpleResponses: false,
          invokePermission: true,
        },
      },
      simAws,
    );
  }

  async function request(simAws: SimAws, api: SimHttpApi): Promise<Response> {
    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({
        input: `${api.apiEndpoint}/orders/42?tenant=acme`,
      }).toString(),
      { headers: { authorization: "token-1" } },
    );
  }

  it("receives the event AWS documents and passes its context on", async () => {
    // Given an authorizer that passes on what it was sent
    const simAws = new SimAws();
    const api = await protectedApi(simAws, (event) =>
      policy("Allow", event, { received: JSON.stringify(event), tier: "gold" }),
    );

    // When a request reaches its route
    const response = await request(simAws, api);

    // Then the handler finds the principal and the context in the authorizer
    // block
    assertResponseStatus(response, 200, await describeResponse(response));
    const { requestContext } =
      (await response.json()) as SimHttpApiPayload1Event;
    assertObjectMatches(requestContext.authorizer, {
      principalId: "customer-7",
      tier: "gold",
    });

    // And the authorizer was sent the 1.0 authorizer event
    const received = JSON.parse(
      String(requestContext.authorizer["received"]),
    ) as SimHttpApiPayload1AuthorizerEvent;
    const { accountId, regionName } = api.accountRegionScope;
    assertObjectMatches(received, {
      version: "1.0",
      type: "REQUEST",
      methodArn:
        `arn:aws:execute-api:${regionName}:${accountId}:${api.apiId}` +
        "/$default/GET/orders/{orderId}",
      identitySource: "token-1,acme",
      authorizationToken: "token-1,acme",
      resource: "/orders/{orderId}",
      path: "/orders/42",
      httpMethod: "GET",
      queryStringParameters: { tenant: "acme" },
      pathParameters: { orderId: "42" },
      stageVariables: {},
    });
    expect(received).not.toHaveProperty("body");
    expect(received.requestContext).not.toHaveProperty("authorizer");
  });

  it("refuses a request its policy denies", async () => {
    // Given an authorizer that says no
    const simAws = new SimAws();
    const api = await protectedApi(simAws, (event) => policy("Deny", event));

    // When a request reaches its route
    const response = await request(simAws, api);

    // Then it is forbidden
    assertResponseStatus(response, 403, await describeResponse(response));
  });

  it("answers 500 to a simple response, which the format does not have", async () => {
    // Given an authorizer answering in the payload format 2.0 shape
    const simAws = new SimAws();
    const api = await protectedApi(simAws, () => ({ isAuthorized: true }));

    // When a request reaches its route
    const response = await request(simAws, api);

    // Then the endpoint could not read the answer
    assertResponseStatus(response, 500, await describeResponse(response));
  });

  it("is asked about every request when it has no identity source", async () => {
    // Given an authorizer that names nothing a request has to carry
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        requestAuthorizer: {
          functionName: "session-authorizer",
          handler: (event) =>
            policy(
              "Allow",
              event as unknown as SimHttpApiPayload1AuthorizerEvent,
            ),
          payloadFormatVersion: "1.0",
          identitySource: [],
          enableSimpleResponses: false,
          invokePermission: true,
        },
      },
      simAws,
    );

    // When a request carrying no credentials arrives
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
    );

    // Then the function decided it
    assertResponseStatus(response, 200, await describeResponse(response));
  });

  it("sits in front of an integration taking the other format", async () => {
    // Given a 1.0 authorizer in front of a 2.0 integration
    const simAws = new SimAws();
    const api = await protectedApi(
      simAws,
      (event) => policy("Allow", event, { tier: "gold" }),
      "2.0",
    );

    // When a request reaches its route
    const response = await request(simAws, api);

    // Then the handler reads the context where payload format 2.0 has it
    assertObjectMatches(await response.json(), {
      version: "2.0",
      requestContext: { authorizer: { lambda: { tier: "gold" } } },
    });
  });
});
