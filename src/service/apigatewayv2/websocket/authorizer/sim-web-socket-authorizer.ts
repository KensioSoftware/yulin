import {
  SimHttpApiAuthorizer,
  type SimHttpApiAuthorizerId,
  type SimHttpApiAuthorizerView,
} from "../../api/authorizer/sim-http-api-authorizer.js";
import type { SimHttpApiLambdaUri } from "../../api/integration/sim-http-api-lambda-uri.js";
import type {
  SimWebSocketIdentityInput,
  SimWebSocketIdentitySource,
} from "./sim-web-socket-identity-source.js";

interface SimWebSocketAuthorizerProperties {
  readonly authorizerId: SimHttpApiAuthorizerId;
  readonly name: string;
  readonly lambdaUri: SimHttpApiLambdaUri;
  readonly identitySources: readonly SimWebSocketIdentitySource[];
}

/**
 * A simulated WebSocket API Lambda authorizer.
 *
 * Its function decides whether a client may connect. The payload format,
 * simple responses and result caching belong to HTTP API authorizers. The
 * function here always answers with an IAM policy, once for each connection.
 */
export class SimWebSocketAuthorizer extends SimHttpApiAuthorizer {
  public readonly authorizerType = "REQUEST" as const;
  public readonly lambdaUri: SimHttpApiLambdaUri;

  readonly #identitySources: readonly SimWebSocketIdentitySource[];

  constructor(properties: SimWebSocketAuthorizerProperties) {
    super(properties);
    this.lambdaUri = properties.lambdaUri;
    this.#identitySources = [...properties.identitySources];
  }

  /**
   * Whether a client has every identity source. An authorizer without any
   * takes every client.
   */
  identifies(input: SimWebSocketIdentityInput): boolean {
    return this.#identitySources.every((source) => source.isPresent(input));
  }

  /**
   * Get the AWS-like view of this authorizer.
   */
  view(): SimHttpApiAuthorizerView {
    return {
      AuthorizerId: this.authorizerId,
      Name: this.name,
      AuthorizerType: this.authorizerType,
      IdentitySource: this.#identitySources.map(({ expression }) => expression),
      AuthorizerUri: this.lambdaUri.uri,
    };
  }
}
