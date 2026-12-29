import { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import type {
  SimCreateAuthorizerCommandInput,
  SimCreateAuthorizerCommandOutput,
} from "../../command/authorizer/authorizer.command.js";
import type { SimApiGatewayV2RequestOptions } from "../../command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../../command/sim-api-gateway-v2-unsimulated-input.js";
import type { SimHttpApiAccess } from "../../command/sim-http-api-access.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import { SimWebSocketAuthorizer } from "../authorizer/sim-web-socket-authorizer.js";
import { SimWebSocketIdentitySource } from "../authorizer/sim-web-socket-identity-source.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

/**
 * The options that configure an HTTP API authorizer, with the value of each
 * that asks for nothing.
 */
const httpApiOptions = [
  ["AuthorizerPayloadFormatVersion", undefined],
  ["AuthorizerResultTtlInSeconds", 0],
  ["EnableSimpleResponses", false],
  ["JwtConfiguration", undefined],
] as const;

const acceptedCreateAuthorizerOptions = [
  "ApiId",
  "Name",
  "AuthorizerType",
  "AuthorizerUri",
  "IdentitySource",
  ...httpApiOptions.map(([option]) => option),
];

/**
 * The half of CreateAuthorizer that makes a WebSocket API authorizer.
 */
export class SimWebSocketAuthorizerCommand {
  readonly #access: SimHttpApiAccess;

  constructor(properties: { readonly access: SimHttpApiAccess }) {
    this.#access = properties.access;
  }

  /**
   * Handle a CreateAuthorizer command naming a WebSocket API.
   */
  createAuthorizer(
    api: SimWebSocketApi,
    input: SimCreateAuthorizerCommandInput,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateAuthorizerCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("CreateAuthorizer");
    const name = unsimulated.require("Name", input.Name);
    const type = unsimulated.require("AuthorizerType", input.AuthorizerType);

    if (type !== "REQUEST") {
      throw new SimApiGatewayV2BadRequest(
        "Invalid authorizer type. Only REQUEST authorizer type is supported " +
          "on WEBSOCKET protocol Apis.",
      );
    }

    unsimulated.refuseUnaccepted(input, acceptedCreateAuthorizerOptions);
    this.#refuseHttpApiOptions(input);

    const lambdaUri = SimHttpApiLambdaUri.parseAuthorizerUri(
      unsimulated.require("AuthorizerUri", input.AuthorizerUri),
    );
    const identitySources = (input.IdentitySource ?? []).map(
      (expression) => new SimWebSocketIdentitySource(expression),
    );

    this.#access.authorize({
      method: "POST",
      apiId: api.apiId,
      childPath: "/authorizers",
      caller: options?.caller,
    });

    const authorizer = new SimWebSocketAuthorizer({
      authorizerId: api.authorizers.allocateId(),
      name,
      lambdaUri,
      identitySources,
    });
    api.authorizers.add(authorizer);

    return { ...authorizer.view(), $metadata: {} };
  }

  /**
   * Refuse the options AWS documents for HTTP API authorizers alone. What AWS
   * answers to one of them on a WebSocket API is not documented.
   */
  #refuseHttpApiOptions(input: SimCreateAuthorizerCommandInput): void {
    const asked = new Map<string, unknown>(Object.entries(input));

    for (const [option, nothing] of httpApiOptions) {
      const value = asked.get(option);

      if (value !== undefined && value !== nothing) {
        throw new SimApiGatewayV2Unsimulated(
          `CreateAuthorizer ${option} is not simulated on a WebSocket API: ` +
            `AWS documents it for HTTP API authorizers only`,
        );
      }
    }
  }
}
