import { assertArrayEmpty } from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValue } from "../template/value/sim-cfn-template-value.js";
import {
  samHttpApiTemplateLogicalId,
  simCfnSamHttpApiTemplateFactory,
} from "./api/sim-cfn-sam-http-api-template.factory.js";

describe("SAM Serverless HttpApi CORS expansion", () => {
  it.for<[string, SimCfnTemplateValue, object | undefined]>([
    ["true", true, { AllowOrigins: ["*"] }],
    ["false", false, undefined],
    [
      "one origin",
      "https://example.com",
      { AllowOrigins: ["https://example.com"] },
    ],
    [
      "an intrinsic function",
      { "Fn::Split": [",", "https://a.example,https://b.example"] },
      { AllowOrigins: ["https://a.example", "https://b.example"] },
    ],
    [
      "the object form",
      { AllowOrigins: ["https://example.com"], MaxAge: 60 },
      { AllowOrigins: ["https://example.com"], MaxAge: 60 },
    ],
    ["one member alone", { AllowMethods: ["GET"] }, { AllowMethods: ["GET"] }],
  ])("reads a CorsConfiguration of %s", async ([, declared, expected]) => {
    // Given a SAM HTTP API with a CORS configuration written one of SAM's ways
    const simAws = new SimAws();

    // When it is deployed
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: simCfnSamHttpApiTemplateFactory.make({
        apiProperties: { CorsConfiguration: declared },
      }),
    });
    await stack.waitForDeployComplete();

    // Then the API has the configuration SAM would have given it
    const { Items } = await simAws.apiGatewayV2().getApis({ input: {} });
    expect(Items[0]?.CorsConfiguration).toStrictEqual(expected);
    assertArrayEmpty(
      stack.ignoredProperties.filter(
        (ignored) => ignored.logicalId === samHttpApiTemplateLogicalId,
      ),
    );
  });
});
