import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoAuthorizationCode } from "../../user-pool/auth/sim-cognito-authorization-code.js";
import type { SimCognitoUserPoolClient } from "../../user-pool/client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import { simCognitoCodeRedirect } from "./sim-cognito-authorize-redirect.js";
import type { SimCognitoHostedSignedIn } from "./sim-cognito-hosted-signed-in.js";

interface SimCognitoCodeGrantProperties {
  readonly clock: SimClock;
}

/**
 * A sign-in the authorize endpoint is about to send back to an application.
 */
export interface SimCognitoAuthorizeGrantRequest {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly signedIn: SimCognitoHostedSignedIn;
  readonly redirectUri: string;
  readonly scopes: readonly string[];
  readonly state?: string | undefined;
  readonly codeChallenge?: string | undefined;
  readonly nonce?: string | undefined;
}

/**
 * The first half of the authorization code grant, which hands the browser a
 * code for the application's own server to exchange.
 */
export class SimCognitoCodeGrant {
  private readonly clock: SimClock;

  constructor(properties: SimCognitoCodeGrantProperties) {
    this.clock = properties.clock;
  }

  /**
   * The callback URL with a new authorization code in its query.
   */
  location(request: SimCognitoAuthorizeGrantRequest): string {
    const { pool, client, signedIn, redirectUri } = request;
    const code = new SimCognitoAuthorizationCode({
      username: signedIn.user.username,
      clientId: client.id,
      redirectUri,
      scopes: request.scopes,
      issuedAt: this.clock.now(),
      codeChallenge: request.codeChallenge,
      nonce: request.nonce,
      federated: signedIn.federated,
    });

    pool.auth.addAuthorizationCode(code);

    return simCognitoCodeRedirect(redirectUri, code.value, request.state);
  }
}
