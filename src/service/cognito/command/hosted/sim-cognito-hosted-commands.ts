import type { SimCognitoPoolMetrics } from "../../metric/sim-cognito-pool-metrics.js";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoFederatedSignIn } from "../../user-pool/idp/sim-cognito-federated-sign-in.js";
import type { SimCognitoMachineTokenIssuer } from "../../user-pool/token/sim-cognito-machine-token-issuer.js";
import type { SimCognitoTokenIssuer } from "../../user-pool/token/sim-cognito-token-issuer.js";
import type { SimCognitoUserPoolTriggers } from "../../user-pool/trigger/sim-cognito-user-pool-triggers.js";
import type { SimCognitoUserFactory } from "../../user-pool/user/sim-cognito-user-factory.js";
import type { SimCognitoFirstFactorChallenge } from "../auth/sim-cognito-first-factor-challenge.js";
import { SimCognitoAuthorizeEndpoint } from "./sim-cognito-authorize-endpoint.js";
import { SimCognitoHostedSignIn } from "./sim-cognito-hosted-sign-in.js";
import { SimCognitoAuthorizeGrants } from "./sim-cognito-authorize-grants.js";
import { SimCognitoAuthorizeRequest } from "./sim-cognito-authorize-request.js";
import { SimCognitoCodeGrant } from "./sim-cognito-code-grant.js";
import { SimCognitoImplicitGrant } from "./sim-cognito-implicit-grant.js";
import { SimCognitoLogoutEndpoint } from "./sim-cognito-logout-endpoint.js";
import { SimCognitoRevokeEndpoint } from "./sim-cognito-revoke-endpoint.js";
import { SimCognitoTokenEndpoint } from "./sim-cognito-token-endpoint.js";
import { SimCognitoUserInfoEndpoint } from "./sim-cognito-user-info-endpoint.js";

interface SimCognitoHostedCommandsProperties {
  readonly poolMetrics: SimCognitoPoolMetrics;
  readonly tokenIssuer: SimCognitoTokenIssuer;
  readonly machineTokenIssuer: SimCognitoMachineTokenIssuer;
  readonly userFactory: SimCognitoUserFactory;

  /**
   * The trigger runner the API operations use, which a federated sign-in runs
   * the pool's sign-up and sign-in triggers through.
   */
  readonly triggers: SimCognitoUserPoolTriggers;

  /**
   * What asks a user for a passkey, shared with the API sign-ins so a passkey
   * at the hosted domain answers the same kind of challenge.
   */
  readonly challenge: SimCognitoFirstFactorChallenge;
  readonly clock: SimClock;
}

/**
 * The endpoints a pool's hosted domain serves.
 *
 * These are not SDK commands, and nothing authorizes an IAM caller for them:
 * they are what a browser and an application's own server reach over HTTP,
 * holding no AWS credentials at all, in the same way `InitiateAuth` holds
 * none. They are built here with the token issuer the API sign-ins use, so a
 * hosted sign-in and an API sign-in hand out the same kind of token.
 */
export class SimCognitoHostedCommands {
  public readonly authorize: SimCognitoAuthorizeEndpoint;
  public readonly token: SimCognitoTokenEndpoint;
  public readonly revoke: SimCognitoRevokeEndpoint;
  public readonly userInfo: SimCognitoUserInfoEndpoint;
  public readonly logout = new SimCognitoLogoutEndpoint();

  constructor(properties: SimCognitoHostedCommandsProperties) {
    const { tokenIssuer, userFactory, triggers, challenge, clock } = properties;

    this.authorize = new SimCognitoAuthorizeEndpoint({
      signIn: new SimCognitoHostedSignIn({
        federatedSignIn: new SimCognitoFederatedSignIn({
          userFactory,
          triggers,
        }),
        challenge,
        clock,
        triggers,
      }),
      grants: new SimCognitoAuthorizeGrants({
        code: new SimCognitoCodeGrant({ clock }),
        implicit: new SimCognitoImplicitGrant(properties),
        request: new SimCognitoAuthorizeRequest(),
      }),
    });
    this.revoke = new SimCognitoRevokeEndpoint({ clock });
    this.userInfo = new SimCognitoUserInfoEndpoint({ clock });
    this.token = new SimCognitoTokenEndpoint({
      poolMetrics: properties.poolMetrics,
      tokenIssuer,
      machineTokenIssuer: properties.machineTokenIssuer,
      clock,
    });
  }
}
