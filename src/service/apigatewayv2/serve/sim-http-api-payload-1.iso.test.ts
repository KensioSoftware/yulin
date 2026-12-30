import {
  CreateApiMappingCommand,
  CreateDomainNameCommand,
} from "@aws-sdk/client-apigatewayv2";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertObjectMatches,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";
import type { SimHttpApiPayload1Event } from "./payload-1/sim-http-api-payload-1-event.type.js";

describe("A sim HTTP API integration taking payload format 1.0", () => {
  /** A handler answering with the event it was invoked with. */
  const echo = (event: unknown): unknown => ({
    statusCode: 200,
    body: JSON.stringify(event),
  });

  async function send(
    simAws: SimAws,
    url: string,
    init?: RequestInit,
  ): Promise<Response> {
    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: url }).toString(),
      init,
    );
  }

  async function eventFrom(
    response: Response,
  ): Promise<SimHttpApiPayload1Event> {
    assertResponseStatus(response, 200, await describeResponse(response));

    return (await response.json()) as SimHttpApiPayload1Event;
  }

  it("sends the event AWS documents for the format", async () => {
    // Given a route whose integration asks for payload format 1.0
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: echo,
        payloadFormatVersion: "1.0",
        routeKeys: ["POST /orders/{orderId}"],
      },
      simAws,
    );
    const orderId = faker.string.uuid();

    // When it is requested with a repeated query parameter, a cookie and a
    // body
    const response = await send(
      simAws,
      `${api.apiEndpoint}/orders/${orderId}?tag=a&tag=b`,
      {
        method: "POST",
        headers: { "content-type": "text/plain", cookie: "a=1; b=2" },
        body: "two boxes",
      },
    );

    // Then the handler reads the 1.0 members
    const event = await eventFrom(response);
    assertObjectMatches(event, {
      version: "1.0",
      resource: "/orders/{orderId}",
      path: `/orders/${orderId}`,
      httpMethod: "POST",
      queryStringParameters: { tag: "b" },
      multiValueQueryStringParameters: { tag: ["a", "b"] },
      pathParameters: { orderId },
      stageVariables: null,
      body: "two boxes",
      isBase64Encoded: false,
    });
    assertIdentical(event.headers?.["cookie"], "a=1; b=2");
    assertObjectMatches(event.requestContext, {
      accountId: api.accountRegionScope.accountId,
      apiId: api.apiId,
      domainName: api.hostname,
      domainPrefix: api.apiId,
      httpMethod: "POST",
      resourceId: null,
      resourcePath: "/orders/{orderId}",
      stage: "$default",
    });
    // An open route still has an authorizer block, unlike a REST API's
    expect(event.requestContext.authorizer).toStrictEqual({
      claims: null,
      scopes: null,
    });
    expect(event.requestContext.identity).not.toHaveProperty("apiKey");
  });

  it("names the $default route as the resource", async () => {
    // Given a catch-all route
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      { handler: echo, payloadFormatVersion: "1.0" },
      simAws,
    );

    // When any path is requested
    const event = await eventFrom(
      await send(simAws, `${api.apiEndpoint}/anywhere`),
    );

    // Then the resource is the route key, and the path is the request's
    assertIdentical(event.resource, "$default");
    assertIdentical(event.path, "/anywhere");
  });

  it("keeps the base path of an API mapping in the path", async () => {
    // Given an API mapped under a base path of a custom domain
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: echo,
        payloadFormatVersion: "1.0",
        routeKeys: ["GET /pets"],
      },
      simAws,
    );
    const domainName = "shop.example.test";
    await simAws
      .apiGatewayV2()
      .createDomainName(
        new CreateDomainNameCommand({ DomainName: domainName }),
      );
    await simAws.apiGatewayV2().createApiMapping(
      new CreateApiMappingCommand({
        DomainName: domainName,
        ApiId: api.apiId,
        ApiMappingKey: "orders",
        Stage: "$default",
      }),
    );

    // When it is requested through the domain
    const event = await eventFrom(
      await send(simAws, `https://${domainName}/orders/pets`),
    );

    // Then the path is the one the client asked for, on the client's domain
    assertIdentical(event.path, "/orders/pets");
    assertObjectMatches(event.requestContext, {
      domainName,
      domainPrefix: "shop",
      resourcePath: "/pets",
    });
  });

  it("sends a header the handler returned more than once", async () => {
    // Given a handler returning two cookies
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 201,
          multiValueHeaders: { "set-cookie": ["a=1", "b=2"] },
          body: "created",
        }),
        payloadFormatVersion: "1.0",
      },
      simAws,
    );

    // When it is requested
    const response = await send(simAws, api.apiEndpoint);

    // Then the client gets both
    assertResponseStatus(response, 201, await describeResponse(response));
    assertArrayEquals(response.headers.getSetCookie(), ["a=1", "b=2"]);
  });

  it("answers 500 to a result with no status code", async () => {
    // Given a handler returning a bare value, which payload format 2.0 wraps
    // in a 200
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      { handler: () => ({ ok: true }), payloadFormatVersion: "1.0" },
      simAws,
    );

    // When it is requested
    const response = await send(simAws, api.apiEndpoint);

    // Then the endpoint could not read the result
    assertResponseStatus(response, 500, await describeResponse(response));
  });

  it("carries the caller of an AWS_IAM route in the identity", async () => {
    // Given a route IAM authorizes, and a user allowed to call it
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      { handler: echo, payloadFormatVersion: "1.0", iamAuthorization: true },
      simAws,
    );
    const username = faker.string.alpha(12);
    const { User } = await simAws
      .iam()
      .createUser({ input: { UserName: username } });
    await simAws.iam().putUserPolicy({
      input: {
        UserName: username,
        PolicyName: "call-the-api",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            { Effect: "Allow", Action: "execute-api:Invoke", Resource: "*" },
          ],
        }),
      },
    });
    const userArn = User.Arn;

    // When the user calls it
    const event = await eventFrom(
      await send(simAws, api.apiEndpoint, {
        headers: { "x-sim-aws-caller": userArn },
      }),
    );

    // Then the identity names them
    assertIdentical(event.requestContext.identity.userArn, userArn);
  });
});
