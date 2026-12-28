import {
  SimCognitoOAuthError,
  type SimCognitoOAuthErrorCode,
} from "../../error/sim-cognito-oauth.error.js";
import { SimCognitoMachineScopes } from "../../user-pool/client/sim-cognito-machine-scopes.js";
import type { SimCognitoUserPoolClient } from "../../user-pool/client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoMachineTokenIssuer } from "../../user-pool/token/sim-cognito-machine-token-issuer.js";
import { readSimCognitoClientMetadata } from "./sim-cognito-token-client-metadata.js";
import type {
  SimCognitoTokenInput,
  SimCognitoTokenOutput,
} from "./hosted-auth.command.js";

interface SimCognitoClientCredentialsGrantProperties {
  readonly machineTokenIssuer: SimCognitoMachineTokenIssuer;
}

function refuse(code: SimCognitoOAuthErrorCode, description: string): never {
  throw new SimCognitoOAuthError({ code, description, redirectable: false });
}

/**
 * The client credentials grant, which gives an application an access token for
 * its own app client id and secret.
 *
 * No user is involved. The answer is an access token alone, carrying custom
 * scopes that resource servers of the pool define.
 */
export class SimCognitoClientCredentialsGrant {
  private readonly machineTokenIssuer: SimCognitoMachineTokenIssuer;

  constructor(properties: SimCognitoClientCredentialsGrantProperties) {
    this.machineTokenIssuer = properties.machineTokenIssuer;
  }

  private static requestedScopes(scope = ""): readonly string[] {
    return scope.split(" ").filter((name) => name !== "");
  }

  /**
   * Answer a client credentials grant with an access token.
   */
  async grant(
    pool: SimCognitoUserPool,
    client: SimCognitoUserPoolClient,
    input: SimCognitoTokenInput,
  ): Promise<SimCognitoTokenOutput> {
    if (!client.hasSecret || !client.oauth.allowsClientCredentialsGrant) {
      refuse(
        "unauthorized_client",
        `App client ${client.id} is not allowed the client credentials ` +
          `grant: it needs a secret, AllowedOAuthFlowsUserPoolClient and an ` +
          `AllowedOAuthFlows of 'client_credentials'`,
      );
    }

    const token = await this.machineTokenIssuer.issue({
      pool,
      client,
      scopes: this.grantedScopes(pool, client, input.scope),
      clientMetadata: readSimCognitoClientMetadata(input.aws_client_metadata),
    });

    return {
      access_token: token.accessToken,
      token_type: "Bearer",
      expires_in: token.expiresIn,
    };
  }

  private grantedScopes(
    pool: SimCognitoUserPool,
    client: SimCognitoUserPoolClient,
    scope: string | undefined,
  ): readonly string[] {
    const scopes = new SimCognitoMachineScopes({
      pool,
      client,
      requested: SimCognitoClientCredentialsGrant.requestedScopes(scope),
    });

    if (scopes.unknown !== undefined) {
      refuse(
        "invalid_scope",
        `scope '${scopes.unknown}' is not a custom scope any resource ` +
          `server of user pool ${pool.id} defines`,
      );
    }

    if (scopes.notAllowed !== undefined) {
      refuse(
        "invalid_grant",
        `scope '${scopes.notAllowed}' is not one of app client ` +
          `${client.id}'s AllowedOAuthScopes`,
      );
    }

    return scopes.granted;
  }
}
