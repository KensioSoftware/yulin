import {
  assertIdentical,
  assertResponseStatus,
  assertTypeString,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { simCfnHttpApiTemplateFactory } from "./sim-cfn-http-api-template.factory.js";

describe("Deploying a sim HTTP API with a CorsConfiguration", () => {
  it("answers the preflight CDK's corsPreflight configures", async () => {
    // Given the CorsConfiguration CDK writes, with one member misspelt
    const simAws = simAwsInEuWest2();
    const origin = "https://example.com";
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeKeys: ["POST /orders"],
        apiProperties: {
          CorsConfiguration: {
            AllowOrigins: [origin],
            AllowMethods: ["POST"],
            AllowHeaders: ["authorization"],
            AllowCredentials: "true",
            MaxAge: 864_000,
            AllowedOrigins: ["*"],
          },
        },
      }),
    );
    const apiEndpoint = stack.outputs.get("ApiEndpoint")?.value;
    assertTypeString(apiEndpoint);

    // When a browser sends a preflight
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: `${apiEndpoint}/orders` }).toString(),
      {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      },
    );

    // Then the deployed API answers it, and the member it has no use for is
    // recorded
    assertResponseStatus(response, 204, await describeResponse(response));
    assertIdentical(
      response.headers.get("access-control-allow-origin"),
      origin,
    );
    assertIdentical(
      response.headers.get("access-control-allow-credentials"),
      "true",
    );
    assertIdentical(response.headers.get("access-control-max-age"), "864000");
    const [reason] = ignoredReasons(stack);
    expect(reason).toContain("CorsConfiguration.AllowedOrigins");
  });
});
