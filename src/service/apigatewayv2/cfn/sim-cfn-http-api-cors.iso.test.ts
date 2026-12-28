import {
  assertArrayEmpty,
  assertIdentical,
  assertResponseStatus,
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
import { simCfnHttpApiTemplateFactory } from "./sim-cfn-http-api-template.factory.js";
import { simCfnImportedHttpApiTemplateFactory } from "./sim-cfn-imported-http-api-template.factory.js";

describe("Deploying a sim HTTP API with a CorsConfiguration", () => {
  it("answers the preflight CDK's corsPreflight configures", async () => {
    // Given the CorsConfiguration CDK writes, with one member misspelt and the ten
    // days its documentation asks for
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

    // Then the deployed API answers it, and the two members it cannot use are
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
    assertIdentical(response.headers.get("access-control-max-age"), null);
    const reasons = ignoredReasons(stack).join("\n");
    expect(reasons).toContain("CorsConfiguration.AllowedOrigins");
    expect(reasons).toContain("CorsConfiguration.MaxAge is 864000");
  });

  it("leaves no API behind when an import's configuration is refused", async () => {
    // Given an API declared as a document, with a MaxAge that is no integer
    const simAws = simAwsInEuWest2();
    const template = simCfnImportedHttpApiTemplateFactory.make({
      apiProperties: { CorsConfiguration: { MaxAge: 0.5 } },
    });

    // When the template is deployed
    const error = await deployHttpApiFailure(simAws, template);

    // Then the deployment fails, and the imported API is gone
    expect(error.message).toContain("MaxAge is 0.5");
    const { Items: apis } = await simAws.apiGatewayV2().getApis({ input: {} });
    assertArrayEmpty(apis);
  });
});
