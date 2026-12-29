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
import type { SimHttpApiAccessLogSettingsInput } from "../api/stage/access-log/sim-http-api-access-log-settings.type.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";

describe("Logging a sim HTTP API's HTTP proxy integration", () => {
  const logGroupName = "/aws/vendedlogs/storefront";

  function accessLogSettings(simAws: SimAws): SimHttpApiAccessLogSettingsInput {
    const { accountId, regionName } =
      simAws.accountRegionScope().accountRegionScope;

    return {
      DestinationArn: `arn:aws:logs:${regionName}:${accountId}:log-group:${logGroupName}`,
      Format:
        "$context.status $context.integration.status " +
        "$context.integrationStatus $context.error.message " +
        "$context.integrationErrorMessage",
    };
  }

  async function loggedLines(simAws: SimAws): Promise<string> {
    const { events } = await simAws
      .logs()
      .filterLogEvents({ input: { logGroupName } });

    return (events ?? []).map((event) => event.message).join("\n");
  }

  /** Serve one GET, and give back its response and its access log line. */
  async function logged(
    simAws: SimAws,
    input: Partial<SimHttpApiHttpProxyInput>,
  ): Promise<{ response: Response; line: string }> {
    const api = await simHttpApiHttpProxyFactory.make(
      { ...input, accessLogSettings: accessLogSettings(simAws) },
      simAws,
    );
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
    );

    return { response, line: await loggedLines(simAws) };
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

  it("answers 503 for an integration that forwards to itself", async () => {
    // Given an API with a route whose integration is that same route
    const simAws = new SimAws();
    const api = await simHttpApiHttpProxyFactory.make(
      { accessLogSettings: accessLogSettings(simAws) },
      simAws,
    );
    const loopUrl = `${api.apiEndpoint}/loop`;
    const { IntegrationId } = await simAws.apiGatewayV2().createIntegration({
      input: {
        ApiId: api.apiId,
        IntegrationType: "HTTP_PROXY",
        IntegrationMethod: "ANY",
        IntegrationUri: loopUrl,
        PayloadFormatVersion: "1.0",
      },
    });
    await simAws.apiGatewayV2().createRoute({
      input: {
        ApiId: api.apiId,
        RouteKey: "GET /loop",
        Target: `integrations/${IntegrationId}`,
      },
    });

    // When the route is called
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: loopUrl }).toString(),
    );

    // Then the loop is ended, and the log says it was one
    assertResponseStatus(response, 503, await describeResponse(response));
    assertStringIncludes(await loggedLines(simAws), "is taken to be in a loop");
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
