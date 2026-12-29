import {
  CreateApiCommand,
  DeleteCorsConfigurationCommand,
  GetApiCommand,
  ImportApiCommand,
  UpdateApiCommand,
} from "@aws-sdk/client-apigatewayv2";
import { faker } from "@faker-js/faker/locale/en";
import { assertIdentical, assertTrue, assertUndefined } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimApiGatewayV2NotFound } from "../../error/sim-api-gateway-v2.error.js";
import { simHttpApiOpenApiDocumentFactory } from "../../openapi/sim-http-api-openapi-document.factory.js";

describe("Changing a sim HTTP API", () => {
  const corsConfiguration = {
    AllowOrigins: [`https://${faker.internet.domainName()}`],
    AllowMethods: ["GET"],
    MaxAge: 60,
  };

  it("changes what the command names and keeps the rest", async () => {
    // Given an API with a description and a CORS configuration
    const simAws = new SimAws();
    const { ApiId } = await simAws.apiGatewayV2().createApi(
      new CreateApiCommand({
        Name: "orders",
        ProtocolType: "HTTP",
        Description: "Order intake",
        CorsConfiguration: corsConfiguration,
      }),
    );

    // When its name and its endpoint setting are updated
    const updated = await simAws.apiGatewayV2().updateApi(
      new UpdateApiCommand({
        ApiId,
        Name: "intake",
        DisableExecuteApiEndpoint: true,
      }),
    );

    // Then those two changed and the others did not
    assertIdentical(updated.Name, "intake");
    assertTrue(updated.DisableExecuteApiEndpoint);
    assertIdentical(updated.Description, "Order intake");
    expect(updated.CorsConfiguration).toStrictEqual(corsConfiguration);
  });

  it("replaces a CORS configuration whole", async () => {
    // Given an API with a CORS configuration
    const simAws = new SimAws();
    const { ApiId } = await simAws.apiGatewayV2().createApi(
      new CreateApiCommand({
        Name: "orders",
        ProtocolType: "HTTP",
        CorsConfiguration: corsConfiguration,
      }),
    );

    // When another is given in its place
    await simAws.apiGatewayV2().updateApi(
      new UpdateApiCommand({
        ApiId,
        CorsConfiguration: { AllowOrigins: ["*"] },
      }),
    );

    // Then nothing of the first is left
    const fetched = await simAws
      .apiGatewayV2()
      .getApi(new GetApiCommand({ ApiId }));
    expect(fetched.CorsConfiguration).toStrictEqual({ AllowOrigins: ["*"] });
  });

  it("deletes a CORS configuration", async () => {
    // Given an API with one
    const simAws = new SimAws();
    const { ApiId } = await simAws.apiGatewayV2().createApi(
      new CreateApiCommand({
        Name: "orders",
        ProtocolType: "HTTP",
        CorsConfiguration: corsConfiguration,
      }),
    );

    // When it is deleted
    await simAws
      .apiGatewayV2()
      .deleteCorsConfiguration(new DeleteCorsConfigurationCommand({ ApiId }));

    // Then the API reports none
    const fetched = await simAws
      .apiGatewayV2()
      .getApi(new GetApiCommand({ ApiId }));
    assertUndefined(fetched.CorsConfiguration);
  });

  it("refuses an API that does not exist", async () => {
    // Given a simulated AWS with no APIs
    const simAws = new SimAws();

    // When one is updated
    // Then it is not found
    await expect(
      simAws
        .apiGatewayV2()
        .updateApi(new UpdateApiCommand({ ApiId: "abcdefghij", Name: "x" })),
    ).rejects.toThrow(SimApiGatewayV2NotFound);
  });

  it.each([-2, 1.5, 86_401])("refuses a MaxAge of %d", async (maxAge) => {
    // Given a simulated AWS
    const simAws = new SimAws();

    // When an API is created with a MaxAge that is out of range or not whole
    // Then it is refused
    await expect(
      simAws.apiGatewayV2().createApi(
        new CreateApiCommand({
          Name: "orders",
          ProtocolType: "HTTP",
          CorsConfiguration: { MaxAge: maxAge },
        }),
      ),
    ).rejects.toThrow(`MaxAge is ${String(maxAge)}`);
  });

  it.each([-1, 0, 86_400])("takes a MaxAge of %d", async (maxAge) => {
    // Given a simulated AWS
    const simAws = new SimAws();

    // When an API is created with a MaxAge at an edge of the range
    const { CorsConfiguration: cors } = await simAws.apiGatewayV2().createApi(
      new CreateApiCommand({
        Name: "orders",
        ProtocolType: "HTTP",
        CorsConfiguration: { MaxAge: maxAge },
      }),
    );

    // Then the API reports it
    assertIdentical(cors?.MaxAge, maxAge);
  });

  it("imports a CORS configuration from an OpenAPI document", async () => {
    // Given a document carrying the CORS extension
    const simAws = new SimAws();
    const document = {
      ...simHttpApiOpenApiDocumentFactory.make(),
      "x-amazon-apigateway-cors": {
        allowOrigins: ["https://example.com"],
        allowMethods: ["GET", "OPTIONS"],
        allowHeaders: ["authorization"],
        exposeHeaders: ["x-order-id"],
        allowCredentials: true,
        maxAge: 3600,
      },
    };

    // When it is imported
    const imported = await simAws
      .apiGatewayV2()
      .importApi(new ImportApiCommand({ Body: JSON.stringify(document) }));

    // Then the API has the configuration the document declared
    expect(imported.CorsConfiguration).toStrictEqual({
      AllowOrigins: ["https://example.com"],
      AllowMethods: ["GET", "OPTIONS"],
      AllowHeaders: ["authorization"],
      ExposeHeaders: ["x-order-id"],
      AllowCredentials: true,
      MaxAge: 3600,
    });
  });
});
