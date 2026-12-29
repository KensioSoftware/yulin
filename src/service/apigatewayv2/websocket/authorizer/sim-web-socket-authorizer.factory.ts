import { AsyncMappedFactory } from "@kensio/part-factory";

import { simApiGatewayServicePrincipal } from "../../../apigateway/sim-api-gateway-service-principal.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../../lambda/function/code/lambda-zip-file-input.js";
import { SimHttpApiExecuteApiArn } from "../../api/sim-http-api-execute-api-arn.js";
import type { SimCreateAuthorizerCommandOutput } from "../../command/authorizer/authorizer.command.js";
import type { SimWebSocketAuthorizerEvent } from "../serve/sim-web-socket-event.type.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

interface SimWebSocketAuthorizerFactoryInput {
  readonly functionName: string;
  /** The function code that decides about each client. */
  readonly handler: (event: SimWebSocketAuthorizerEvent) => unknown;
  readonly identitySource: string;
  /** Whether the function lets the API invoke it as this authorizer. */
  readonly invokePermission: boolean;
}

/**
 * Creates a Lambda authorizer on a WebSocket API, and the function behind it,
 * through the ordinary commands. The default one admits a client that sends
 * any `X-Chat-Token` header.
 */
export const simWebSocketAuthorizerFactory = new AsyncMappedFactory<
  SimWebSocketAuthorizerFactoryInput,
  SimCreateAuthorizerCommandOutput,
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({
    functionName: "chat-authorizer",
    handler: ({ methodArn }): unknown => ({
      principalId: "client",
      policyDocument: {
        Version: "2012-10-17",
        Statement: [
          {
            Effect: "Allow",
            Action: "execute-api:Invoke",
            Resource: methodArn,
          },
        ],
      },
    }),
    identitySource: "route.request.header.X-Chat-Token",
    invokePermission: true,
  }),
  async (input, { simAws, api }) => {
    const { FunctionArn } = await simAws.lambda().createFunction({
      input: {
        FunctionName: input.functionName,
        Role: "arn:aws:iam::111111111111:role/ChatAuthorizerRole",
        Code: { ZipFile: makeLambdaZipFileInput(input.handler) },
      },
    });
    const authorizer = await simAws.apiGatewayV2().createAuthorizer({
      input: {
        ApiId: api.apiId,
        Name: "token",
        AuthorizerType: "REQUEST",
        AuthorizerUri: FunctionArn,
        IdentitySource: [input.identitySource],
      },
    });

    if (input.invokePermission) {
      await simAws.lambda().addPermission({
        input: {
          FunctionName: input.functionName,
          StatementId: "authorizer-invoke",
          Action: "lambda:InvokeFunction",
          Principal: simApiGatewayServicePrincipal,
          SourceArn: SimHttpApiExecuteApiArn.forAuthorizer(
            api,
            authorizer.AuthorizerId,
          ).toString(),
        },
      });
    }

    return authorizer;
  },
);
