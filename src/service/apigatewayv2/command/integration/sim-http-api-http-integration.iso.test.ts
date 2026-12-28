import {
  CreateIntegrationCommand,
  type CreateIntegrationCommandInput,
  GetIntegrationsCommand,
} from "@aws-sdk/client-apigatewayv2";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import type { SimCreateIntegrationCommandOutput } from "./integration.command.js";

describe("Creating an HTTP proxy integration on a sim HTTP API", () => {
  /** Create an integration on a new API, changing a valid input. */
  async function create(
    simAws: SimAws,
    changes: Partial<CreateIntegrationCommandInput>,
  ): Promise<SimCreateIntegrationCommandOutput & { ApiId: string }> {
    const { ApiId } = await simAws.apiGatewayV2().createApi({
      input: { Name: "storefront", ProtocolType: "HTTP" },
    });
    const created = await simAws.apiGatewayV2().createIntegration(
      new CreateIntegrationCommand({
        ApiId,
        IntegrationType: "HTTP_PROXY",
        IntegrationMethod: "ANY",
        IntegrationUri: "https://backend.example.com/{proxy}",
        PayloadFormatVersion: "1.0",
        ...changes,
      }),
    );

    return { ...created, ApiId };
  }

  async function refusal(
    changes: Partial<CreateIntegrationCommandInput>,
  ): Promise<Error> {
    const error = await assertThrowsErrorAsync(async () => {
      await create(new SimAws(), changes);
    });
    assertInstanceOf(error, SimApiGatewayV2BadRequest);

    return error;
  }

  it("reads back with its method and URI", async () => {
    // Given an integration on an HTTP endpoint, reached over the internet
    const simAws = new SimAws();
    const { ApiId, IntegrationId } = await create(simAws, {
      ConnectionType: "INTERNET",
    });

    // When the API's integrations are listed
    const { Items } = await simAws
      .apiGatewayV2()
      .getIntegrations(new GetIntegrationsCommand({ ApiId }));

    // Then the integration is described as it was created
    expect(Items).toStrictEqual([
      {
        IntegrationId,
        IntegrationType: "HTTP_PROXY",
        IntegrationMethod: "ANY",
        IntegrationUri: "https://backend.example.com/{proxy}",
        PayloadFormatVersion: "1.0",
      },
    ]);
  });

  it.each([
    [
      "payload format 2.0",
      { PayloadFormatVersion: "2.0" },
      "An HTTP_PROXY integration takes '1.0'",
    ],
    [
      "no method",
      { IntegrationMethod: undefined },
      "requires IntegrationMethod",
    ],
    [
      "a lower-case method",
      { IntegrationMethod: "get" },
      "IntegrationMethod 'get' is not an upper-case HTTP method",
    ],
    [
      "a URI with no scheme",
      { IntegrationUri: "backend.example.com/orders" },
      "is not a fully qualified HTTP or HTTPS URL",
    ],
    [
      "a URI with no host",
      { IntegrationUri: "https://" },
      "is not a fully qualified HTTP or HTTPS URL",
    ],
  ])("refuses %s, as AWS does", async (_name, changes, message) => {
    // Given an input AWS documents as invalid
    // When an integration is created from it
    const error = await refusal(changes);

    // Then it is refused, and a stack asking for it would fail
    expect(error).not.toBeInstanceOf(SimApiGatewayV2Unsimulated);
    expect(error.message).toContain(message);
  });

  it.each([
    [
      "a VPC link",
      { ConnectionType: "VPC_LINK" as const },
      "ConnectionType 'VPC_LINK' is not simulated",
    ],
    [
      "a load balancer listener",
      {
        IntegrationUri:
          "arn:aws:elasticloadbalancing:us-east-1:888888888888:listener/app/a/b/c",
      },
      "is a private integration",
    ],
    [
      "a stage variable in the URI",
      { IntegrationUri: ["https://$", "{stageVariables.url}/orders"].join("") },
      "names a stage variable",
    ],
    [
      "parameter mapping",
      { RequestParameters: { "append:header.a": "b" } },
      "RequestParameters is not simulated",
    ],
    [
      "a method on a Lambda proxy integration",
      { IntegrationType: "AWS_PROXY" as const },
      "IntegrationMethod is not simulated",
    ],
  ])("refuses %s as unsimulated", async (_name, changes, message) => {
    // Given an input AWS takes and this simulation does not
    // When an integration is created from it
    const error = await refusal(changes);

    // Then the refusal is one a template deploys without
    assertInstanceOf(error, SimApiGatewayV2Unsimulated);
    expect(error.message).toContain(message);
  });

  it("keeps the URI it was given", async () => {
    // Given a URI the URL parser would rewrite
    const uri = "HTTPS://Backend.example.com";

    // When an integration is created on it
    const created = await create(new SimAws(), { IntegrationUri: uri });

    // Then the API hands back what it was given
    assertIdentical(created.IntegrationUri, uri);
  });
});
