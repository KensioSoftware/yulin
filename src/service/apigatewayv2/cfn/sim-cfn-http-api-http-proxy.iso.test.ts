import {
  assertIdentical,
  assertResponseStatus,
  assertStringIncludes,
  assertTypeString,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  deployHttpApiFailure,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";
import type { SimHttpApi } from "../api/sim-http-api.js";
import { simCfnHttpApiTemplateFactory } from "./sim-cfn-http-api-template.factory.js";
import { simCfnImportedHttpApiTemplateFactory } from "./sim-cfn-imported-http-api-template.factory.js";

describe("Deploying a template with an HTTP proxy integration", () => {
  /** An API outside the stack, whose function names the path it was asked. */
  async function pathBackend(simAws: SimAws): Promise<SimHttpApi> {
    return await simHttpApiLambdaProxyFactory.make(
      {
        apiName: "backend",
        functionName: "backend",
        handler: (event) => ({ statusCode: 200, body: event.rawPath }),
      },
      simAws,
    );
  }

  async function get(
    simAws: SimAws,
    stack: SimCfnDeployedStack,
    path: string,
  ): Promise<Response> {
    const apiEndpoint = stack.outputs.get("ApiEndpoint")?.value;
    assertTypeString(apiEndpoint);

    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: `${apiEndpoint}${path}` }).toString(),
    );
  }

  it("serves a route through the integration", async () => {
    // Given a template whose integration forwards to another API
    const simAws = simAwsInEuWest2();
    const backend = await pathBackend(simAws);
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeKeys: ["GET /shop/{proxy+}"],
        integrationProperties: {
          IntegrationType: "HTTP_PROXY",
          IntegrationMethod: "GET",
          ConnectionType: "INTERNET",
          IntegrationUri: backend.apiEndpoint.concat("/store/{proxy}"),
          PayloadFormatVersion: "1.0",
        },
      }),
    );

    // When a request reaches it
    const response = await get(simAws, stack, "/shop/a/b");

    // Then the other API answers, and no property was left out
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), "/store/a/b");
    expect(ignoredReasons(stack)).toStrictEqual([]);
  });

  it("serves an imported document's http_proxy operation", async () => {
    // Given a template declaring the API as a document
    const simAws = simAwsInEuWest2();
    const backend = await pathBackend(simAws);
    const stack = await deployHttpApi(
      simAws,
      simCfnImportedHttpApiTemplateFactory.make({
        paths: {
          "/orders/{orderId}": {
            get: {
              "x-amazon-apigateway-integration": {
                type: "http_proxy",
                httpMethod: "ANY",
                uri: backend.apiEndpoint.concat("/intake/{orderId}"),
                payloadFormatVersion: "1.0",
              },
            },
          },
        },
      }),
    );

    // When a request reaches it
    const response = await get(simAws, stack, "/orders/42");

    // Then the endpoint the document names answers
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), "/intake/42");
  });

  it("skips an integration through a VPC link, and its route", async () => {
    // Given a private integration on a load balancer listener
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        integrationProperties: {
          IntegrationType: "HTTP_PROXY",
          IntegrationMethod: "ANY",
          ConnectionType: "VPC_LINK",
          ConnectionId: "abc123",
          IntegrationUri:
            "arn:aws:elasticloadbalancing:eu-west-2:888888888888:listener/app/a/b/c",
          PayloadFormatVersion: "1.0",
        },
      }),
    );

    // Then the rest of the stack deploys without them
    expect(
      new Set(stack.skippedResources.map((resource) => resource.logicalId)),
    ).toStrictEqual(new Set(["Integration", "Route1"]));
    assertStringIncludes(
      String(stack.getResource("Integration")?.skippedReason),
      "ConnectionType 'VPC_LINK' is not simulated",
    );
  });

  it("fails on an integration AWS would refuse", async () => {
    // Given an HTTP proxy integration asking for the Lambda payload format
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const error = await deployHttpApiFailure(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        integrationProperties: {
          IntegrationType: "HTTP_PROXY",
          IntegrationMethod: "GET",
          IntegrationUri: "https://backend.example.com",
          PayloadFormatVersion: "2.0",
        },
      }),
    );

    // Then the stack fails with the command's own reason
    assertStringIncludes(
      error.message,
      "An HTTP_PROXY integration takes '1.0'",
    );
  });

  it("records a method on a Lambda proxy integration", async () => {
    // Given a Lambda proxy integration naming the method Lambda is called with
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        integrationProperties: { IntegrationMethod: "POST" },
      }),
    );

    // Then the function still answers, and the property is recorded
    const response = await get(simAws, stack, "/");
    assertResponseStatus(response, 200, await describeResponse(response));
    assertStringIncludes(
      ignoredReasons(stack).join("\n"),
      "property IntegrationMethod is not simulated",
    );
  });
});
