import {
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import {
  simHttpApiHttpProxyFactory,
  type SimHttpApiHttpProxyInput,
} from "../api/sim-http-api-http-proxy.factory.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";

describe("Logging a sim HTTP API's HTTP proxy integration", () => {
  const logGroupName = "/aws/vendedlogs/storefront";

  /** Serve one GET, and give back its response and its access log line. */
  async function logged(
    simAws: SimAws,
    input: Partial<SimHttpApiHttpProxyInput>,
  ): Promise<{ response: Response; line: string }> {
    const { accountId, regionName } =
      simAws.accountRegionScope().accountRegionScope;
    const api = await simHttpApiHttpProxyFactory.make(
      {
        ...input,
        accessLogSettings: {
          DestinationArn: `arn:aws:logs:${regionName}:${accountId}:log-group:${logGroupName}`,
          Format:
            "$context.status $context.integration.status " +
            "$context.integrationStatus $context.error.message " +
            "$context.integrationErrorMessage",
        },
      },
      simAws,
    );
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
    );
    const { events } = await simAws
      .logs()
      .filterLogEvents({ input: { logGroupName } });

    return {
      response,
      line: (events ?? []).map((event) => event.message).join("\n"),
    };
  }

  it("answers 503 for a host the simulation does not serve", async () => {
    // Given an integration on a host nothing simulated answers on
    const simAws = new SimAws();

    // When a request is served
    const { response, line } = await logged(simAws, {
      integrationUri: "https://backend.example.com/orders",
    });

    // Then the endpoint answers for itself, and logs why
    assertResponseStatus(response, 503, await describeResponse(response));
    expect(await response.json()).toStrictEqual({
      message: "Service Unavailable",
    });
    assertStringIncludes(line, "503 - - Service Unavailable ");
    assertStringIncludes(line, "backend.example.com");
    assertStringIncludes(line, "is not a host this simulation serves");
  });

  it("answers 503 for a parameter the route does not capture", async () => {
    // Given an integration URI naming a parameter, behind a $default route
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make({}, simAws);

    // When a request is served
    const { response, line } = await logged(simAws, {
      integrationUri: backend.apiEndpoint.concat("/pets/{petID}"),
    });

    // Then the log names the parameter
    assertResponseStatus(response, 503, await describeResponse(response));
    assertStringIncludes(
      line,
      "names {petID}, and the route has no path parameter of that name",
    );
  });

  it("logs the status the endpoint answered with", async () => {
    // Given an endpoint answering 404
    const simAws = new SimAws();
    const backend = await simHttpApiLambdaProxyFactory.make(
      { handler: () => ({ statusCode: 404 }) },
      simAws,
    );

    // When a request is served
    const { line } = await logged(simAws, {
      integrationUri: backend.apiEndpoint,
    });

    // Then integration.status holds it, and the Lambda-only variable is a dash
    assertIdentical(line, "404 404 - - -");
  });
});
