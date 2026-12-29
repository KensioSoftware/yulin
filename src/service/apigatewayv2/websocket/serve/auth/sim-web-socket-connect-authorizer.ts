import type { SimApiGatewayV2Router } from "../../../serve/sim-api-gateway-v2-router.js";
import type {
  SimWebSocketAuthorization,
  SimWebSocketAuthorizationRequest,
} from "./sim-web-socket-authorization.js";
import { SimWebSocketIamAuthorizer } from "./sim-web-socket-iam-authorizer.js";
import { SimWebSocketLambdaAuthorizer } from "./sim-web-socket-lambda-authorizer.js";

/**
 * Authorizes a client by whatever its `$connect` route asks for.
 */
export class SimWebSocketConnectAuthorizer {
  readonly #iam: SimWebSocketIamAuthorizer;
  readonly #lambda: SimWebSocketLambdaAuthorizer;

  constructor(properties: { readonly router: SimApiGatewayV2Router }) {
    this.#iam = new SimWebSocketIamAuthorizer(properties);
    this.#lambda = new SimWebSocketLambdaAuthorizer(properties);
  }

  /**
   * Decide whether a client may have the route.
   */
  async authorize(
    request: SimWebSocketAuthorizationRequest,
  ): Promise<SimWebSocketAuthorization> {
    switch (request.route.authorizationType) {
      case "NONE": {
        return { kind: "admitted", admission: {} };
      }
      case "AWS_IAM": {
        return this.#iam.authorize(request);
      }
      case "CUSTOM": {
        return await this.#lambda.authorize(request);
      }
    }
  }
}
