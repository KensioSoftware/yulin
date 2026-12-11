import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import type { SimCognitoAttributeType } from "../user/sim-cognito-user-attributes.js";
import type { SimCognitoUserFactory } from "../user/sim-cognito-user-factory.js";
import type { SimCognitoUsername } from "../user/sim-cognito-username.js";
import type { SimCognitoExternalUser } from "./sim-cognito-external-user.js";
import { SimCognitoFederatedIdentity } from "./sim-cognito-federated-identity.js";
import type { SimCognitoFederatedTriggers } from "./sim-cognito-federated-triggers.js";
import {
  findSimCognitoLinkedUser,
  signInSimCognitoLinkedAtSignUp,
} from "./sim-cognito-identity-holder.js";
import type { SimCognitoUserPoolIdentityProvider } from "./sim-cognito-user-pool-identity-provider.js";

export interface SimCognitoFederatedSignInRequest {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly provider: SimCognitoUserPoolIdentityProvider;

  /**
   * Who the provider is signing in, which the caller settled before getting
   * here: the user `signInAs` put at the provider, or the one the stand-in
   * page for it posted back.
   */
  readonly externalUser: SimCognitoExternalUser;
  readonly now: Date;
}

interface SimCognitoFederatedSignUpProperties {
  readonly userFactory: SimCognitoUserFactory;
  readonly triggers: SimCognitoFederatedTriggers;
}

/**
 * The first sign-in of an external subject, which is a sign-up.
 *
 * It creates the pool's user for the subject, unless the `PreSignUp` handler
 * linked the subject to a user the pool already holds. Then the sign-in lands
 * on that user instead.
 */
export class SimCognitoFederatedSignUp {
  private readonly userFactory: SimCognitoUserFactory;
  private readonly triggers: SimCognitoFederatedTriggers;

  constructor(properties: SimCognitoFederatedSignUpProperties) {
    this.userFactory = properties.userFactory;
    this.triggers = properties.triggers;
  }

  /**
   * Build and sign in the pool's user for a subject it has never seen.
   *
   * The order is the sign-up's order. `PreSignUp` runs on a user that is not
   * in the pool yet, so a handler that throws leaves the pool without it, and
   * `PostConfirmation` runs on the user the pool now holds.
   *
   * `autoConfirmUser` has nothing to do here. A federated user is created in
   * `EXTERNAL_PROVIDER` and never passes through `UNCONFIRMED`, so there is no
   * confirmation for a handler to skip. `autoVerifyEmail` and `autoVerifyPhone`
   * are applied, as they are for a sign-up.
   */
  async signUp(
    request: SimCognitoFederatedSignInRequest,
    username: SimCognitoUsername,
    attributes: readonly SimCognitoAttributeType[],
  ): Promise<SimCognitoUser> {
    const { pool, client, provider, externalUser, now } = request;

    const user = this.userFactory.federated({
      username,
      attributes,
      schema: pool.settings.schema,
      identity: SimCognitoFederatedIdentity.of(
        provider,
        externalUser.subject,
        now,
      ),
    });

    const preSignUp = await this.triggers.beforeSignUp({ pool, client, user });
    const linked = findSimCognitoLinkedUser(request);

    if (linked !== undefined) {
      return signInSimCognitoLinkedAtSignUp(linked, attributes);
    }

    preSignUp.verifyAttributesOf(user);
    pool.addUser(user);

    await this.triggers.afterSignUp({ pool, client, user });

    return user;
  }
}
