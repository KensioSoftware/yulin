import { AsyncMappedFactory } from "@kensio/part-factory";

import { assertDefined } from "../../../util/type-guard/defined.js";
import { simApiGatewayServicePrincipal } from "../../apigateway/sim-api-gateway-service-principal.js";
import type { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import type { SimWebSocketEvent } from "./serve/sim-web-socket-event.type.js";
import type { SimWebSocketApi } from "./sim-web-socket-api.js";

/**
 * What a test asks for when it wants a WebSocket API that serves something.
 */
export interface SimWebSocketApiLambdaProxyInput {
  readonly functionName: string;
  /** The function code every route of the API hands its events to. */
  readonly handler: (event: SimWebSocketEvent) => unknown;
  /** The execution Role the function runs as. */
  readonly roleArn: string;
  readonly routeSelectionExpression: string;
  readonly routeKeys: readonly string[];
  readonly stageName: string;
  readonly stageVariables: Readonly<Record<string, string>>;
  readonly disableExecuteApiEndpoint: boolean;
  /**
   * The end of the source ARN the function grants its permission to, after
   * `<api-id>/`, or undefined to grant nothing. The default covers every
   * stage and route.
   */
  readonly permittedSource: string | undefined;
}

/**
 * Creates a WebSocket API whose routes all invoke one simulated Lambda
 * function, through the ordinary commands.
 *
 * The API is in the default Account and Region of the simulated AWS it is
 * given.
 */
export const simWebSocketApiLambdaProxyFactory = new AsyncMappedFactory<
  SimWebSocketApiLambdaProxyInput,
  SimWebSocketApi,
  SimAws
>(
  () => ({
    functionName: "chat",
    handler: (): unknown => ({ statusCode: 200 }),
    roleArn: "arn:aws:iam::111111111111:role/ChatRole",
    routeSelectionExpression: "$request.body.action",
    routeKeys: ["$default"],
    stageName: "dev",
    stageVariables: {},
    disableExecuteApiEndpoint: false,
    permittedSource: "*",
  }),
  async (input, simAws) => {
    const simLambda = simAws.lambda();
    const { FunctionArn: functionArn } = await simLambda.createFunction({
      input: {
        FunctionName: input.functionName,
        Role: input.roleArn,
        Code: { ZipFile: makeLambdaZipFileInput(input.handler) },
      },
    });

    const simApiGatewayV2 = simAws.apiGatewayV2();
    const { ApiId } = await simApiGatewayV2.createApi({
      input: {
        Name: "chat",
        ProtocolType: "WEBSOCKET",
        RouteSelectionExpression: input.routeSelectionExpression,
        DisableExecuteApiEndpoint: input.disableExecuteApiEndpoint,
      },
    });
    const { IntegrationId } = await simApiGatewayV2.createIntegration({
      input: {
        ApiId,
        IntegrationType: "AWS_PROXY",
        IntegrationUri: functionArn,
      },
    });

    await Promise.all(
      input.routeKeys.map(async (RouteKey) =>
        simApiGatewayV2.createRoute({
          input: { ApiId, RouteKey, Target: `integrations/${IntegrationId}` },
        }),
      ),
    );
    await simApiGatewayV2.createStage({
      input: {
        ApiId,
        StageName: input.stageName,
        AutoDeploy: true,
        StageVariables: input.stageVariables,
      },
    });

    const api = simApiGatewayV2.findWebSocketApi(ApiId);
    assertDefined(api, `Simulated WebSocket API ${ApiId} after CreateApi`);

    if (input.permittedSource !== undefined) {
      const { accountId, regionName } = api.accountRegionScope;
      await simLambda.addPermission({
        input: {
          FunctionName: input.functionName,
          StatementId: "web-socket-invoke",
          Action: "lambda:InvokeFunction",
          Principal: simApiGatewayServicePrincipal,
          SourceArn: `arn:aws:execute-api:${regionName}:${accountId}:${ApiId}/${input.permittedSource}`,
        },
      });
    }

    return api;
  },
);
