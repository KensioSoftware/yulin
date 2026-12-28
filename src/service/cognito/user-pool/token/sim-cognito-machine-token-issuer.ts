import { randomUUID } from "node:crypto";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimCognitoMachineTokenRequest } from "../trigger/sim-cognito-machine-token-event.js";
import type { SimCognitoUserPoolTriggers } from "../trigger/sim-cognito-user-pool-triggers.js";
import { simCognitoEpochSeconds } from "./sim-cognito-token-claims.js";

interface SimCognitoMachineTokenIssuerProperties {
  readonly clock: SimClock;
  readonly triggers: SimCognitoUserPoolTriggers;
}

/**
 * An access token an application got for itself.
 */
export interface SimCognitoMachineToken {
  readonly accessToken: string;
  readonly expiresIn: number;
}

/**
 * Issues the access tokens applications get for themselves.
 *
 * The token names no user. Its `sub` is the app client id and it has no
 * `username`, and there is no id token or refresh token to go with it.
 *
 * The pool does not remember one, because nothing presents it back to the pool.
 * It is for the API that the resource server stands for.
 */
export class SimCognitoMachineTokenIssuer {
  private readonly clock: SimClock;
  private readonly triggers: SimCognitoUserPoolTriggers;

  constructor(properties: SimCognitoMachineTokenIssuerProperties) {
    this.clock = properties.clock;
    this.triggers = properties.triggers;
  }

  /**
   * Sign an access token for an application, running the pool's `V3_0` token
   * trigger over it first.
   */
  async issue(
    request: SimCognitoMachineTokenRequest,
  ): Promise<SimCognitoMachineToken> {
    const { pool, client } = request;
    const override = await this.triggers.machineTokenGeneration(request);
    const scopes = override.scopes.applyTo(request.scopes);
    const issuedAt = simCognitoEpochSeconds(this.clock.now());
    const expiresIn = client.tokenValidity.accessToken.seconds;

    return {
      accessToken: pool.signingKey.sign(
        override.accessToken.applyTo({
          sub: client.id,
          token_use: "access",
          ...(scopes.length > 0 && { scope: scopes.join(" ") }),
          auth_time: issuedAt,
          iss: pool.issuerUrl,
          exp: issuedAt + expiresIn,
          iat: issuedAt,
          jti: randomUUID(),
          client_id: client.id,
        }),
      ),
      expiresIn,
    };
  }
}
