import {
  CreateApiMappingCommand,
  CreateDomainNameCommand,
} from "@aws-sdk/client-apigatewayv2";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";

describe("A sim HTTP API answering cross-origin requests", () => {
  const origin = `https://${faker.internet.domainName()}`;

  /** Send a request as a browser page on an origin would. */
  async function send(
    simAws: SimAws,
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: url }).toString(),
      init,
    );
  }

  /** The preflight a browser sends before a cross-origin POST. */
  function preflightFrom(from: string): RequestInit {
    return {
      method: "OPTIONS",
      headers: { origin: from, "access-control-request-method": "POST" },
    };
  }

  /** The CORS headers a response carries. */
  function corsHeaders(response: Response): Record<string, string> {
    return Object.fromEntries(
      [...response.headers].filter(([name]) =>
        name.startsWith("access-control-"),
      ),
    );
  }

  it("answers a preflight no route takes", async () => {
    // Given an API with a CORS configuration and no OPTIONS route
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["POST /orders"],
        corsConfiguration: {
          AllowOrigins: [origin],
          AllowMethods: ["GET", "POST"],
          AllowHeaders: ["authorization", "content-type"],
          ExposeHeaders: ["x-order-id"],
          AllowCredentials: true,
          MaxAge: 300,
        },
      },
      simAws,
    );

    // When a browser asks whether it may POST
    const response = await send(
      simAws,
      `${api.apiEndpoint}/orders`,
      preflightFrom(origin),
    );

    // Then the endpoint answers with the configuration
    assertResponseStatus(response, 204, await describeResponse(response));
    expect(corsHeaders(response)).toStrictEqual({
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "GET,POST",
      "access-control-allow-headers": "authorization,content-type",
      "access-control-allow-credentials": "true",
      "access-control-max-age": "300",
    });
  });

  it("gives an origin that is not allowed no CORS headers", async () => {
    // Given an API allowing one origin
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["POST /orders"],
        corsConfiguration: { AllowOrigins: [origin] },
      },
      simAws,
    );
    const url = `${api.apiEndpoint}/orders`;

    // When a page somewhere else sends a preflight and the request itself
    const elsewhere = "https://elsewhere.example";
    const preflight = await send(simAws, url, preflightFrom(elsewhere));
    const posted = await send(simAws, url, {
      method: "POST",
      headers: { origin: elsewhere },
    });

    // Then both are answered with nothing a browser would accept
    assertResponseStatus(preflight, 204, await describeResponse(preflight));
    expect(corsHeaders(preflight)).toStrictEqual({});
    assertResponseStatus(posted, 200, await describeResponse(posted));
    expect(corsHeaders(posted)).toStrictEqual({});
  });

  it("gives an OPTIONS request that is no preflight no CORS headers", async () => {
    // Given an API routing OPTIONS, with a CORS configuration
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["OPTIONS /orders"],
        corsConfiguration: { AllowOrigins: [origin], ExposeHeaders: ["x-id"] },
      },
      simAws,
    );

    // When the request names its origin and no method it means to use
    const response = await send(simAws, `${api.apiEndpoint}/orders`, {
      method: "OPTIONS",
      headers: { origin },
    });

    // Then the route answers, and the endpoint adds nothing
    assertResponseStatus(response, 200, await describeResponse(response));
    expect(corsHeaders(response)).toStrictEqual({});
  });

  it("replaces the CORS headers an integration returns", async () => {
    // Given a handler sending CORS headers of its own behind an API that has
    // a CORS configuration
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 201,
          headers: {
            "access-control-allow-origin": "https://from-the-handler.example",
            "access-control-allow-methods": "DELETE",
            "x-order-id": "YL-1",
          },
          body: "created",
        }),
        corsConfiguration: {
          AllowOrigins: ["*"],
          ExposeHeaders: ["x-order-id"],
        },
      },
      simAws,
    );

    // When a page calls it
    const response = await send(simAws, api.apiEndpoint, {
      headers: { origin },
    });

    // Then the configuration decides, and the rest of the response is the
    // handler's
    assertResponseStatus(response, 201, await describeResponse(response));
    expect(corsHeaders(response)).toStrictEqual({
      "access-control-allow-origin": "*",
      "access-control-expose-headers": "x-order-id",
    });
    assertIdentical(response.headers.get("x-order-id"), "YL-1");
    assertIdentical(await response.text(), "created");
  });

  it("passes on the CORS headers of an integration when it has none", async () => {
    // Given a handler sending CORS headers behind an API with no
    // configuration of its own
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 200,
          headers: { "access-control-allow-origin": origin },
        }),
        routeKeys: ["GET /orders"],
      },
      simAws,
    );
    const url = `${api.apiEndpoint}/orders`;

    // When a page calls it, after a preflight
    const preflight = await send(simAws, url, preflightFrom(origin));
    const response = await send(simAws, url, { headers: { origin } });

    // Then the handler's header is the one sent, and nothing answers the
    // preflight
    assertResponseStatus(preflight, 404, await describeResponse(preflight));
    expect(corsHeaders(response)).toStrictEqual({
      "access-control-allow-origin": origin,
    });
  });

  it("sends a preflight to the route that takes it", async () => {
    // Given a CORS configuration on an API whose ANY route is protected
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["ANY /orders"],
        iamAuthorization: true,
        corsConfiguration: { AllowOrigins: ["*"] },
      },
      simAws,
    );

    // When a browser sends a preflight, which never carries credentials
    const response = await send(
      simAws,
      `${api.apiEndpoint}/orders`,
      preflightFrom(origin),
    );

    // Then the route refuses it, as it would a request
    assertResponseStatus(response, 403, await describeResponse(response));
    assertIdentical(response.headers.get("access-control-allow-origin"), null);
  });

  it("answers a preflight through an OPTIONS route with its own headers", async () => {
    // Given an unprotected OPTIONS route beside the configuration
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({ statusCode: 204 }),
        routeKeys: ["OPTIONS /{proxy+}"],
        corsConfiguration: { AllowOrigins: ["*"], AllowMethods: ["*"] },
      },
      simAws,
    );

    // When a browser sends a preflight
    const response = await send(
      simAws,
      `${api.apiEndpoint}/orders`,
      preflightFrom(origin),
    );

    // Then the integration gives the status and the configuration the headers
    assertResponseStatus(response, 204, await describeResponse(response));
    expect(corsHeaders(response)).toStrictEqual({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "*",
    });
  });

  it("allows any origin of a scheme", async () => {
    // Given an API allowing every https origin
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      { corsConfiguration: { AllowOrigins: ["https://*"] } },
      simAws,
    );

    // When a page of each scheme calls it
    const secure = await send(simAws, api.apiEndpoint, { headers: { origin } });
    const plain = await send(simAws, api.apiEndpoint, {
      headers: { origin: "http://insecure.example" },
    });

    // Then the https one is named and the other is given nothing
    assertIdentical(secure.headers.get("access-control-allow-origin"), origin);
    assertIdentical(plain.headers.get("access-control-allow-origin"), null);
  });

  it("answers a preflight under a named stage and nowhere else", async () => {
    // Given an API served from a named stage alone
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["POST /orders"],
        stageNames: ["dev"],
        corsConfiguration: { AllowOrigins: ["*"] },
      },
      simAws,
    );

    // When a preflight is sent inside the stage and outside it
    const inside = await send(
      simAws,
      `${api.apiEndpoint}/dev/orders`,
      preflightFrom(origin),
    );
    const outside = await send(
      simAws,
      `${api.apiEndpoint}/orders`,
      preflightFrom(origin),
    );

    // Then only the stage answers it
    assertResponseStatus(inside, 204, await describeResponse(inside));
    assertResponseStatus(outside, 404, await describeResponse(outside));
  });

  it("answers a preflight on a custom domain name", async () => {
    // Given an API mapped to a domain of its own
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["POST /orders"],
        corsConfiguration: { AllowOrigins: [origin] },
      },
      simAws,
    );
    const domainName = "api.example.test";
    await simAws
      .apiGatewayV2()
      .createDomainName(
        new CreateDomainNameCommand({ DomainName: domainName }),
      );
    await simAws.apiGatewayV2().createApiMapping(
      new CreateApiMappingCommand({
        DomainName: domainName,
        ApiId: api.apiId,
        Stage: "$default",
      }),
    );

    // When a browser sends a preflight to that domain
    const response = await send(
      simAws,
      `https://${domainName}/orders`,
      preflightFrom(origin),
    );

    // Then it is answered as it is on the generated endpoint
    assertResponseStatus(response, 204, await describeResponse(response));
    assertIdentical(
      response.headers.get("access-control-allow-origin"),
      origin,
    );
  });
});
