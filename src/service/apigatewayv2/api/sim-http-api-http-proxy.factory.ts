import { AsyncMappedFactory } from "@kensio/part-factory";

import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimHttpApiCorsConfiguration } from "./cors/sim-http-api-cors.type.js";
import type { SimHttpApi } from "./sim-http-api.js";
import type { SimHttpApiAccessLogSettingsInput } from "./stage/access-log/sim-http-api-access-log-settings.type.js";

/**
 * What a test asks for when it wants an HTTP API in front of an HTTP endpoint.
 */
export interface SimHttpApiHttpProxyInput {
  readonly apiName: string;
  /** The endpoint every route of the API forwards its requests to. */
  readonly integrationUri: string;
  readonly integrationMethod: string;
  /** The route keys the API routes, all onto the one integration. */
  readonly routeKeys: readonly string[];
  readonly stageName: string;
  readonly corsConfiguration: SimHttpApiCorsConfiguration | undefined;
  readonly accessLogSettings: SimHttpApiAccessLogSettingsInput | undefined;
}

/**
 * Creates an HTTP API that forwards every request to an HTTP endpoint, through
 * the ordinary commands.
 *
 * ```typescript
 * const backend = await simHttpApiLambdaProxyFactory.make({}, simAws);
 * const api = await simHttpApiHttpProxyFactory.make(
 *   { integrationUri: backend.apiEndpoint },
 *   simAws,
 * );
 * ```
 *
 * The default endpoint is one no simulation serves.
 */
export const simHttpApiHttpProxyFactory = new AsyncMappedFactory<
  SimHttpApiHttpProxyInput,
  SimHttpApi,
  SimAws
>(
  () => ({
    apiName: "storefront",
    integrationUri: "https://backend.example.com",
    integrationMethod: "ANY",
    routeKeys: ["$default"],
    stageName: "$default",
    corsConfiguration: undefined,
    accessLogSettings: undefined,
  }),
  async (input, simAws) => {
    const simApiGatewayV2 = simAws.apiGatewayV2();
    const { ApiId: apiId } = await simApiGatewayV2.createApi({
      input: {
        Name: input.apiName,
        ProtocolType: "HTTP",
        CorsConfiguration: input.corsConfiguration,
      },
    });
    const { IntegrationId: integrationId } =
      await simApiGatewayV2.createIntegration({
        input: {
          ApiId: apiId,
          IntegrationType: "HTTP_PROXY",
          IntegrationMethod: input.integrationMethod,
          IntegrationUri: input.integrationUri,
          PayloadFormatVersion: "1.0",
        },
      });

    await Promise.all(
      input.routeKeys.map(async (routeKey) =>
        simApiGatewayV2.createRoute({
          input: {
            ApiId: apiId,
            RouteKey: routeKey,
            Target: `integrations/${integrationId}`,
          },
        }),
      ),
    );
    await simApiGatewayV2.createStage({
      input: {
        ApiId: apiId,
        StageName: input.stageName,
        AutoDeploy: true,
        AccessLogSettings: input.accessLogSettings,
      },
    });

    const api = simApiGatewayV2.findApi(apiId);
    assertDefined(api, `sim HTTP API ${apiId} after creation`);

    return api;
  },
);
