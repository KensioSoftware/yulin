import {
  assertFalse,
  assertIdentical,
  assertResponseStatus,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import type { SimPayload2Event } from "../../../serve/payload-2/sim-payload-2-event.type.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiHttpProxyFactory } from "../api/sim-http-api-http-proxy.factory.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";

describe("Connection headers through a sim HTTP API's HTTP proxy integration", () => {
  it("keeps the client's connection headers from the endpoint", async () => {
    // Given an endpoint answering with the request it was sent
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      {
        handler: (event) => ({ statusCode: 200, body: JSON.stringify(event) }),
      },
      simAws,
    );
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint },
      simAws,
    );

    // When a client names one of its headers as belonging to the connection
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
      {
        headers: {
          connection: "keep-alive, X-Hop",
          "keep-alive": "timeout=5",
          "proxy-authorization": "Basic cHJveHk6cHJveHk=",
          "x-hop": "client",
          "x-trace": "abc",
        },
      },
    );
    assertResponseStatus(response, 200, await describeResponse(response));

    // Then the endpoint is sent only the headers meant for it
    const { headers } = (await response.json()) as SimPayload2Event;
    assertUndefined(headers["connection"]);
    assertUndefined(headers["keep-alive"]);
    assertUndefined(headers["proxy-authorization"]);
    assertUndefined(headers["x-hop"]);
    assertIdentical(headers["x-trace"], "abc");
  });

  it("keeps the endpoint's connection headers from the client", async () => {
    // Given an endpoint naming one of its headers the same way
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      {
        handler: () => ({
          statusCode: 200,
          headers: {
            connection: "X-Hop",
            "keep-alive": "timeout=5",
            "proxy-authenticate": "Basic",
            "x-hop": "endpoint",
            "x-pot": "brown",
          },
        }),
      },
      simAws,
    );
    const api = await simHttpApiHttpProxyFactory.make(
      { integrationUri: backend.apiEndpoint },
      simAws,
    );

    // When a request is served
    const { headers } = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
    );

    // Then the client is sent only the headers meant for it
    assertFalse(headers.has("connection"));
    assertFalse(headers.has("keep-alive"));
    assertFalse(headers.has("proxy-authenticate"));
    assertFalse(headers.has("x-hop"));
    assertIdentical(headers.get("x-pot"), "brown");
  });
});
