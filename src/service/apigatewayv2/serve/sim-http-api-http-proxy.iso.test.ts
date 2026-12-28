import {
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";
import {
  assertIdentical,
  assertResponseStatus,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { grantPublicFunctionUrl } from "../../../../test/lambda/public-url-fixture.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import type { SimPayload2Event } from "../../../serve/payload-2/sim-payload-2-event.type.js";
import { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import { simHttpApiHttpProxyFactory } from "../api/sim-http-api-http-proxy.factory.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";
import type { SimHttpApi } from "../api/sim-http-api.js";

describe("Serving a sim HTTP API route with an HTTP proxy integration", () => {
  /** A second API, whose function answers with the request it was sent. */
  async function echoBackend(simAws: SimAws): Promise<SimHttpApi> {
    return await simHttpApiLambdaProxyFactory.make(
      {
        apiName: "backend",
        functionName: "backend",
        handler: (event) => ({
          statusCode: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(event),
        }),
      },
      simAws,
    );
  }

  async function send(
    simAws: SimAws,
    api: SimHttpApi,
    path: string,
    init?: RequestInit,
  ): Promise<Response> {
    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: `${api.apiEndpoint}${path}` }).toString(),
      init,
    );
  }

  /** Send a request, and read back what the echoing backend was sent. */
  async function received(
    simAws: SimAws,
    api: SimHttpApi,
    path: string,
    init?: RequestInit,
  ): Promise<SimPayload2Event> {
    const response = await send(simAws, api, path, init);
    assertResponseStatus(response, 200, await describeResponse(response));

    return (await response.json()) as SimPayload2Event;
  }

  it("forwards the query string, headers and body", async () => {
    // Given a route in front of another API
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const api = await simHttpApiHttpProxyFactory.make(
      {
        routeKeys: ["POST /orders"],
        integrationUri: `${backend.apiEndpoint}/intake`,
      },
      simAws,
    );

    // When a client posts to it
    const event = await received(simAws, api, "/orders?colour=red&size=s%20m", {
      method: "POST",
      headers: { "content-type": "text/plain", "x-trace": "abc" },
      body: "two teapots",
    });

    // Then the backend is sent the same request, on its own host
    assertIdentical(event.rawPath, "/intake");
    assertIdentical(event.rawQueryString, "colour=red&size=s%20m");
    assertIdentical(event.requestContext.http.method, "POST");
    assertIdentical(event.headers["x-trace"], "abc");
    assertIdentical(event.headers["content-type"], "text/plain");
    assertIdentical(event.body, "two teapots");
    expect(event.headers["host"]).toContain(backend.apiId);
  });

  it("returns the endpoint's response as it is", async () => {
    // Given an endpoint answering with a status, a header and a body
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 418,
          headers: { "x-pot": "brown" },
          body: "short and stout",
        }),
      },
      simAws,
    );
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint },
      simAws,
    );

    // When a request is served
    const response = await send(simAws, api, "/");

    // Then the client is given all three
    assertResponseStatus(response, 418, await describeResponse(response));
    assertIdentical(response.headers.get("x-pot"), "brown");
    assertIdentical(await response.text(), "short and stout");
  });

  it("puts the route's path parameters into the URI", async () => {
    // Given a parameterised route and a greedy one
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const pets = await simHttpApiHttpProxyFactory.make(
      {
        routeKeys: ["GET /pets/{petID}"],
        integrationUri: backend.apiEndpoint.concat(
          "/pets/extendedpath/{petID}",
        ),
      },
      simAws,
    );
    const parent = await simHttpApiHttpProxyFactory.make(
      {
        routeKeys: ["ANY /parent/{proxy+}"],
        integrationUri: backend.apiEndpoint.concat("/petstore/{proxy}"),
      },
      simAws,
    );

    // When each is called
    const pet = await received(simAws, pets, "/pets/6");
    const greedy = await received(simAws, parent, "/parent/dogs/a%20b");

    // Then the backend is asked for the path the URI spells out
    assertIdentical(pet.rawPath, "/pets/extendedpath/6");
    assertIdentical(greedy.rawPath, "/petstore/dogs/a%20b");
  });

  it("calls the endpoint with the integration's own method", async () => {
    // Given an integration calling its endpoint with GET
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint, integrationMethod: "GET" },
      simAws,
    );

    // When a client posts to it
    const event = await received(simAws, api, "/", {
      method: "POST",
      body: "ignored",
    });

    // Then the endpoint is sent a GET, which carries no body
    assertIdentical(event.requestContext.http.method, "GET");
    assertUndefined(event.body);
  });

  it("sends the whole request path from a $default route", async () => {
    // Given a $default route on a named stage, whose URI has a path
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: `${backend.apiEndpoint}/v1/`, stageName: "dev" },
      simAws,
    );

    // When it is called with and without a trailing slash
    const bare = await received(simAws, api, "/dev/store/checkout");
    const slashed = await received(simAws, api, "/dev/store/checkout/");

    // Then the path after the stage goes on the end of the URI
    assertIdentical(bare.rawPath, "/v1/store/checkout");
    assertIdentical(slashed.rawPath, "/v1/store/checkout/");
  });

  it("keeps every trailing slash of a $default route's path", async () => {
    // Given a $default route in front of another API
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint },
      simAws,
    );

    // When paths ending in different numbers of slashes are asked for
    const paths = ["/", "//", "/a", "/a/", "/a//"];
    const events = await Promise.all(
      paths.map(async (path) => await received(simAws, api, path)),
    );

    // Then the endpoint is asked for each path as the client wrote it
    expect(events.map((event) => event.rawPath)).toStrictEqual(paths);
  });

  it("keeps a query string the URI has of its own", async () => {
    // Given an integration URI with a query string
    const simAws = new SimAws();
    const backend = await echoBackend(simAws);
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: `${backend.apiEndpoint}/?source=storefront` },
      simAws,
    );

    // When a client sends another
    const event = await received(simAws, api, "/?page=2");

    // Then the endpoint is sent both
    assertIdentical(event.rawQueryString, "source=storefront&page=2");
  });

  it("reaches a Lambda Function URL", async () => {
    // Given a function with a public URL
    const simAws = new SimAws();
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: "greeter",
        Role: "arn:aws:iam::111111111111:role/GreeterRole",
        Code: {
          ZipFile: makeLambdaZipFileInput(() => ({
            statusCode: 200,
            body: "hello",
          })),
        },
      }),
    );
    const { FunctionUrl } = await simAws.lambda().createFunctionUrlConfig(
      new CreateFunctionUrlConfigCommand({
        FunctionName: "greeter",
        AuthType: "NONE",
      }),
    );
    await grantPublicFunctionUrl(simAws.lambda(), "greeter");

    // When an API in front of it is called
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: FunctionUrl },
      simAws,
    );
    const response = await send(simAws, api, "/");

    // Then the function answers
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), "hello");
  });

  it("calls the endpoint anonymously", async () => {
    // Given an endpoint that only admits callers IAM allows
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      { iamAuthorization: true },
      simAws,
    );
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint },
      simAws,
    );
    const { accountId } = simAws.accountRegionScope().accountRegionScope;
    const headers = {
      "x-sim-aws-caller": `arn:aws:iam::${accountId}:root`,
    };

    // When an admitted caller asks the endpoint, and then the API in front
    const direct = await send(simAws, backend, "/", { headers });
    const proxied = await send(simAws, api, "/", { headers });

    // Then the caller's identity stops at the API
    assertResponseStatus(direct, 200, await describeResponse(direct));
    assertResponseStatus(proxied, 403, await describeResponse(proxied));
  });

  it("replaces the endpoint's CORS headers with the API's own", async () => {
    // Given an API with a CORS configuration, before an endpoint with its own
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 200,
          headers: { "access-control-allow-origin": "*" },
        }),
      },
      simAws,
    );
    const api = await simHttpApiHttpProxyFactory.make(
      {
        integrationUri: backend.apiEndpoint,
        corsConfiguration: { AllowOrigins: ["https://shop.example.com"] },
      },
      simAws,
    );

    // When a browser on the allowed origin calls it
    const response = await send(simAws, api, "/", {
      headers: { origin: "https://shop.example.com" },
    });

    // Then the API's header is the one sent
    assertIdentical(
      response.headers.get("access-control-allow-origin"),
      "https://shop.example.com",
    );
  });
});
