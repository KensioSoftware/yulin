import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";
import { SimCognitoMachineScopes } from "../../user-pool/client/sim-cognito-machine-scopes.js";
import type { SimCognitoUserPoolClient } from "../../user-pool/client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoMachineTokenIssuer } from "../../user-pool/token/sim-cognito-machine-token-issuer.js";
import type { SimCognitoAuthResolver } from "../auth/sim-cognito-auth-resolver.js";
import type {
  SimGetClientTokenCommand,
  SimGetClientTokenCommandOutput,
} from "./client-token.command.js";

/**
 * The most scopes one request can name.
 */
const mostScopes = 50;

interface SimCognitoGetClientTokenProperties {
  readonly authResolver: SimCognitoAuthResolver;
  readonly machineTokenIssuer: SimCognitoMachineTokenIssuer;
}

/**
 * The command an application gets an access token for itself with.
 *
 * It does what a client credentials grant does without the pool needing a
 * domain. Real Cognito evaluates no IAM policy for it, because the app client
 * secret is what authenticates the application.
 */
export class SimCognitoGetClientToken {
  private readonly authResolver: SimCognitoAuthResolver;
  private readonly machineTokenIssuer: SimCognitoMachineTokenIssuer;

  constructor(properties: SimCognitoGetClientTokenProperties) {
    this.authResolver = properties.authResolver;
    this.machineTokenIssuer = properties.machineTokenIssuer;
  }

  private static requireAuthenticated(
    client: SimCognitoUserPoolClient,
    secret: string | undefined,
  ): void {
    if (!client.oauth.allowsClientToken) {
      throw new SimCognitoInvalidParameterException(
        `ALLOW_CLIENT_TOKEN_AUTH flow not enabled for app client ${client.id}`,
      );
    }

    if (!client.hasSecret || client.secret !== secret) {
      throw new SimCognitoNotAuthorizedException(
        `Unable to verify secret for client ${client.id}`,
      );
    }
  }

  private static grantedScopes(
    pool: SimCognitoUserPool,
    client: SimCognitoUserPoolClient,
    requested: readonly string[],
  ): readonly string[] {
    if (requested.length > mostScopes) {
      throw new SimCognitoInvalidParameterException(
        `Scopes must hold ${String(mostScopes)} scopes or fewer`,
      );
    }

    const scopes = new SimCognitoMachineScopes({ pool, client, requested });

    if (scopes.unknown !== undefined) {
      throw new SimCognitoInvalidParameterException(
        `Invalid scope requested: ${scopes.unknown} is not a custom scope ` +
          `any resource server of the pool defines`,
      );
    }

    if (scopes.notAllowed !== undefined) {
      throw new SimCognitoNotAuthorizedException(
        `App client ${client.id} is not allowed the scope ${scopes.notAllowed}`,
      );
    }

    return scopes.granted;
  }

  /**
   * Exchange an app client id and secret for an access token.
   */
  async handle(
    command: SimGetClientTokenCommand,
  ): Promise<SimGetClientTokenCommandOutput> {
    const { input } = command;
    const { pool, client } = this.authResolver.client(input.ClientId);

    SimCognitoGetClientToken.requireAuthenticated(client, input.Secret);

    const token = await this.machineTokenIssuer.issue({
      pool,
      client,
      scopes: SimCognitoGetClientToken.grantedScopes(
        pool,
        client,
        input.Scopes ?? [],
      ),
      clientMetadata: input.ClientMetadata,
    });

    return {
      $metadata: {},
      ClientAuthenticationResult: {
        AccessToken: token.accessToken,
        ExpiresIn: token.expiresIn,
        TokenType: "Bearer",
      },
    };
  }
}
