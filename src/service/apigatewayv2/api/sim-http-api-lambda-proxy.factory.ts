import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimPayload2Event } from "../../../serve/payload-2/sim-payload-2-event.type.js";
import { assertDefined } from "../../../util/type-guard/defined.js";
import { simApiGatewayServicePrincipal } from "../../apigateway/sim-api-gateway-service-principal.js";
import { DEFAULT_SIM_AWS_ACCOUNT_ID } from "../../aws/sim-aws-account.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimHttpApiCorsConfiguration } from "./cors/sim-http-api-cors.type.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import type { SimHttpApiAccessLogSettingsInput } from "./stage/access-log/sim-http-api-access-log-settings.type.js";
import type {
  SimHttpApiRouteSettings,
  SimHttpApiRouteSettingsMap,
} from "./stage/settings/sim-http-api-route-settings.type.js";
import type { SimHttpApiPayloadFormatVersion } from "./integration/sim-http-api-integration.js";
import type { SimHttpApi } from "./sim-http-api.js";
import {
  simHttpApiProxyAuthorization,
  type SimHttpApiProxyAuthorizer,
} from "./sim-http-api-proxy-authorization.js";
import type { SimHttpApiProxyRequestAuthorizer } from "./sim-http-api-proxy-request-authorizer.js";

/**
 * What a test asks for when it wants an HTTP API that serves something.
 */
export interface SimHttpApiLambdaProxyInput {
  readonly apiName: string;
  readonly functionName: string;
  /**
   * The Account the function belongs to, which need not be the API's: an
   * integration URI is free to name another one.
   */
  readonly functionAccountId: string;
  readonly roleArn: string;
  /** The function code every route of the API hands its requests to. */
  readonly handler: (event: SimPayload2Event) => unknown;
  /**
   * The format the handler is sent its event in. A handler taking `1.0` reads
   * its event as `unknown`, or casts it.
   */
  readonly payloadFormatVersion: SimHttpApiPayloadFormatVersion;
  readonly disableExecuteApiEndpoint: boolean;
  /** How the API answers cross-origin requests, if it answers them itself. */
  readonly corsConfiguration: SimHttpApiCorsConfiguration | undefined;
  /** The route keys the API routes, all onto the one integration. */
  readonly routeKeys: readonly string[];
  /**
   * The JWT authorizer every route goes through, or undefined for an API
   * whose routes admit anyone.
   */
  readonly jwtAuthorizer: SimHttpApiProxyAuthorizer | undefined;
  /**
   * The Lambda `REQUEST` authorizer every route goes through, or undefined for
   * an API whose routes do not send requests through a function.
   */
  readonly requestAuthorizer: SimHttpApiProxyRequestAuthorizer | undefined;
  /**
   * Whether every route is authorized by IAM instead, which is what an
   * `AWS_IAM` route asks for.
   */
  readonly iamAuthorization: boolean;
  /** The scopes every route asks a token for. */
  readonly authorizationScopes: readonly string[];
  /** The stages the API serves from. */
  readonly stageNames: readonly string[];
  /** The variables every one of those stages carries. */
  readonly stageVariables: Readonly<Record<string, string>>;
  /** The throttle every one of those stages applies to any route. */
  readonly defaultRouteSettings: SimHttpApiRouteSettings | undefined;
  /** The throttles those stages apply to the route keys they name. */
  readonly routeSettings: SimHttpApiRouteSettingsMap | undefined;
  /**
   * Where those stages write an access log line per request, or undefined for
   * stages that log nothing.
   */
  readonly accessLogSettings: SimHttpApiAccessLogSettingsInput | undefined;
  /**
   * Whether the function grants the API permission to invoke it, which it
   * needs before any route serves anything.
   *
   * The grant is the one CDK writes: `apigateway.amazonaws.com` may
   * `lambda:InvokeFunction` for any stage and route of this API. A test about
   * the permission itself turns this off and grants what it means to test.
   */
  readonly invokePermission: boolean;
}

/**
 * Creates an HTTP API that proxies every request to a simulated Lambda
 * function, through the ordinary commands.
 *
 * Four commands and a function stand between a test and a request it can
 * serve, and a test about serving is about none of them. Tests about the
 * commands themselves send them one at a time instead.
 *
 * ```typescript
 * const api = await simHttpApiLambdaProxyFactory.make(
 *   { handler: () => "hello" },
 *   simAws,
 * );
 * const response = await new SimAwsHttp({ simAws }).fetch(
 *   new SimAwsLocalUrl({ input: api.apiEndpoint }).toString(),
 * );
 * ```
 *
 * The API is created in the default Account and Region of the simulated AWS it
 * is given, and so is the function unless another Account is asked for. A test
 * working in another scope sends the commands itself.
 */
export const simHttpApiLambdaProxyFactory = new AsyncMappedFactory<
  SimHttpApiLambdaProxyInput,
  SimHttpApi,
  SimAws
>(
  () => ({
    apiName: "orders",
    functionName: "orders",
    functionAccountId: DEFAULT_SIM_AWS_ACCOUNT_ID,
    roleArn: "arn:aws:iam::111111111111:role/OrdersRole",
    handler: (): string => "hello",
    payloadFormatVersion: "2.0",
    disableExecuteApiEndpoint: false,
    corsConfiguration: undefined,
    routeKeys: ["$default"],
    jwtAuthorizer: undefined,
    requestAuthorizer: undefined,
    iamAuthorization: false,
    authorizationScopes: [],
    stageNames: ["$default"],
    stageVariables: {},
    defaultRouteSettings: undefined,
    routeSettings: undefined,
    accessLogSettings: undefined,
    invokePermission: true,
  }),
  async (input, simAws) => {
    const simLambda = simAws.account(input.functionAccountId).lambda();
    const { FunctionArn: functionArn } = await simLambda.createFunction({
      input: {
        FunctionName: input.functionName,
        Role: input.roleArn,
        Code: { ZipFile: makeLambdaZipFileInput(input.handler) },
      },
    });

    const simApiGatewayV2 = simAws.apiGatewayV2();
    const { ApiId: apiId } = await simApiGatewayV2.createApi({
      input: {
        Name: input.apiName,
        ProtocolType: "HTTP",
        DisableExecuteApiEndpoint: input.disableExecuteApiEndpoint,
        CorsConfiguration: input.corsConfiguration,
      },
    });

    const { IntegrationId: integrationId } =
      await simApiGatewayV2.createIntegration({
        input: {
          ApiId: apiId,
          IntegrationType: "AWS_PROXY",
          IntegrationUri: functionArn,
          PayloadFormatVersion: input.payloadFormatVersion,
        },
      });

    const authorization = await simHttpApiProxyAuthorization(simApiGatewayV2, {
      apiId,
      simAws,
      roleArn: input.roleArn,
      jwtAuthorizer: input.jwtAuthorizer,
      requestAuthorizer: input.requestAuthorizer,
      iamAuthorization: input.iamAuthorization,
      authorizationScopes: input.authorizationScopes,
    });

    await Promise.all(
      input.routeKeys.map(async (routeKey) =>
        simApiGatewayV2.createRoute({
          input: {
            ApiId: apiId,
            RouteKey: routeKey,
            Target: `integrations/${integrationId}`,
            ...authorization,
          },
        }),
      ),
    );

    if (input.invokePermission) {
      // The ARN names the API's own Account and Region, which is where the
      // request arrives, whatever Account the function belongs to.
      const { accountId, regionName } =
        simAws.accountRegionScope().accountRegionScope;
      await simLambda.addPermission({
        input: {
          FunctionName: input.functionName,
          StatementId: "api-gateway-invoke",
          Action: "lambda:InvokeFunction",
          Principal: simApiGatewayServicePrincipal,
          SourceArn: `arn:aws:execute-api:${regionName}:${accountId}:${apiId}/*/*`,
        },
      });
    }

    await Promise.all(
      input.stageNames.map(async (stageName) =>
        simApiGatewayV2.createStage({
          input: {
            ApiId: apiId,
            StageName: stageName,
            AutoDeploy: true,
            StageVariables: input.stageVariables,
            DefaultRouteSettings: input.defaultRouteSettings,
            RouteSettings: input.routeSettings,
            AccessLogSettings: input.accessLogSettings,
          },
        }),
      ),
    );

    // An id CreateApi allocated is an API the store holds, so this is only
    // missing if something is wrong with the simulator itself.
    const api = simApiGatewayV2.findApi(apiId);
    assertDefined(
      api,
      `Simulated API Gateway created the API ${apiId} and then did not hold it`,
    );

    return api;
  },
);
