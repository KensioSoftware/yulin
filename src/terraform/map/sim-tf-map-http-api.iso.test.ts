import {
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { terraformPlanResourceFactory } from "../../../test/terraform/plan/terraform-plan.factory.js";
import { terraformMappingContext as contextFor } from "../../../test/terraform/plan/terraform-mapping-context.js";
import { httpApi } from "./sim-tf-map-http-api.js";
import { httpApiRoute } from "./sim-tf-map-http-api-routes.js";

describe("mapping an HTTP API", () => {
  it("carries the CORS configuration an API answers under", () => {
    // Given an API with a CORS block
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_apigatewayv2_api",
          name: "http",
          values: {
            name: "orders-api",
            protocol_type: "HTTP",
            cors_configuration: [
              {
                allow_origins: ["https://example.com"],
                allow_methods: ["GET"],
                expose_headers: ["x-order-id"],
                allow_credentials: true,
                max_age: 300,
              },
            ],
          },
        }),
      ],
    });

    // When it is mapped
    // Then only the parts configured are carried
    assertObjectEquals(httpApi(context).Properties["CorsConfiguration"], {
      AllowOrigins: ["https://example.com"],
      AllowMethods: ["GET"],
      ExposeHeaders: ["x-order-id"],
      AllowCredentials: true,
      MaxAge: 300,
    });
  });

  it("declares no CORS for an API configured without it", () => {
    // Given an API with no CORS block
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_apigatewayv2_api",
          name: "http",
          values: { name: "orders-api", protocol_type: "HTTP" },
        }),
      ],
    });

    // When it is mapped
    // Then nothing is declared, rather than an empty configuration
    assertUndefined(httpApi(context).Properties["CorsConfiguration"]);
  });

  it("keeps a route target Terraform had already written in full", () => {
    // Given a route whose integration already exists, so Terraform resolved
    // the whole `integrations/<id>` string itself
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_apigatewayv2_route",
          name: "post_orders",
          values: {
            route_key: "POST /orders",
            target: "integrations/abc123",
          },
        }),
      ],
    });

    // When it is mapped
    // Then the string is carried as it is, rather than built again around it
    assertIdentical(
      httpApiRoute(context).Properties["Target"],
      "integrations/abc123",
    );
  });

  it("builds a route target around the integration a reference names", () => {
    // Given a route whose target is unknown because the integration's ID does
    // not exist until the integration does
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_apigatewayv2_route",
          name: "post_orders",
          values: { route_key: "POST /orders" },
          unknown: { target: true },
          references: {
            target: [
              "aws_apigatewayv2_integration.processor.id",
              "aws_apigatewayv2_integration.processor",
            ],
          },
        }),
        terraformPlanResourceFactory.make({
          type: "aws_apigatewayv2_integration",
          name: "processor",
        }),
      ],
    });

    // When it is mapped
    // Then the prefix Terraform wrote itself is put back around the reference,
    // since a reference on its own is the ID without it
    assertObjectEquals(httpApiRoute(context).Properties["Target"], {
      "Fn::Join": [
        "",
        ["integrations/", { Ref: "AwsApigatewayv2IntegrationProcessor" }],
      ],
    });
  });
});
