import { countedSimCognitoFederation } from "../../metric/sim-cognito-counted-request.js";
import type { SimCognitoPoolMetrics } from "../../metric/sim-cognito-pool-metrics.js";
import type { SimCognitoTokenIssuer } from "../../user-pool/token/sim-cognito-token-issuer.js";
import { SimCognitoTriggerOccasion } from "../../user-pool/trigger/sim-cognito-trigger-occasion.js";
import { simCognitoTokenRedirect } from "./sim-cognito-authorize-redirect.js";
import type { SimCognitoAuthorizeGrantRequest } from "./sim-cognito-code-grant.js";
import { SimCognitoGrantedTokens } from "./sim-cognito-granted-tokens.js";

interface SimCognitoImplicitGrantProperties {
  readonly poolMetrics: SimCognitoPoolMetrics;
  readonly tokenIssuer: SimCognitoTokenIssuer;
}

/**
 * The implicit grant, which hands the browser the tokens themselves.
 *
 * It answers with an access token, an id token where the grant carries the
 * `openid` scope, and never a refresh token. The token trigger runs with the
 * source a code grant would have reported.
 */
export class SimCognitoImplicitGrant {
  private readonly poolMetrics: SimCognitoPoolMetrics;
  private readonly tokenIssuer: SimCognitoTokenIssuer;
  private readonly granted = new SimCognitoGrantedTokens();

  constructor(properties: SimCognitoImplicitGrantProperties) {
    this.poolMetrics = properties.poolMetrics;
    this.tokenIssuer = properties.tokenIssuer;
  }

  /**
   * The callback URL with the tokens after its `#`.
   */
  async location(request: SimCognitoAuthorizeGrantRequest): Promise<string> {
    const { pool, client, signedIn, scopes } = request;
    const issued = await countedSimCognitoFederation(
      this.poolMetrics,
      { pool, client },
      signedIn.federated,
      async () =>
        await this.tokenIssuer.issueUnrefreshable({
          pool,
          client,
          user: signedIn.user,
          occasion: signedIn.federated
            ? SimCognitoTriggerOccasion.hostedTokenGeneration
            : SimCognitoTriggerOccasion.tokenGeneration,
          scopes,
          nonce: request.nonce,
        }),
    );

    const tokens = Object.entries(this.granted.body(issued, scopes)).map(
      ([name, value]) => [name, String(value)] as const,
    );

    return simCognitoTokenRedirect(
      request.redirectUri,
      new Map(tokens),
      request.state,
    );
  }
}
