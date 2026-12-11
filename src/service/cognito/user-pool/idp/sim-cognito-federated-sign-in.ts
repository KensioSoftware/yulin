import { requireSimCognitoEnabled } from "../auth/sim-cognito-sign-in.js";
import type { SimCognitoUserPoolTriggers } from "../trigger/sim-cognito-user-pool-triggers.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import type { SimCognitoAttributeType } from "../user/sim-cognito-user-attributes.js";
import type { SimCognitoUserFactory } from "../user/sim-cognito-user-factory.js";
import { requireSimCognitoUsername } from "../user/sim-cognito-username.js";
import { SimCognitoFederatedTriggers } from "./sim-cognito-federated-triggers.js";
import {
  SimCognitoFederatedSignUp,
  type SimCognitoFederatedSignInRequest,
} from "./sim-cognito-federated-sign-up.js";
import { findSimCognitoLinkedUser } from "./sim-cognito-identity-holder.js";
import { requireSimCognitoSameFederatedIdentity } from "./sim-cognito-same-federated-identity.js";

interface SimCognitoFederatedSignInProperties {
  readonly userFactory: SimCognitoUserFactory;
  readonly triggers: SimCognitoUserPoolTriggers;
}

/**
 * Signs an external user in to a pool, creating the pool's own user for it the
 * first time.
 *
 * Cognito keeps a user of its own for every external subject that signs in,
 * because everything downstream of the sign-in works on pool users: the tokens
 * name one, groups hold one, and the pool's own operations describe one. The
 * username it builds is the provider name and the subject with an underscore
 * between them, which is what makes the same subject signing in twice reach
 * the same user rather than a second one.
 *
 * The provider's claims reach the user through the provider's attribute
 * mapping, on every sign-in rather than only the first, because real Cognito
 * updates a mapped attribute when the value at the provider changes.
 *
 * Which triggers fire depends on whether the pool has met this subject before.
 * A first sign-in is a sign-up, and runs `PreSignUp` and `PostConfirmation`.
 * Every sign-in after it is an authentication, and runs `PreAuthentication`
 * and `PostAuthentication`. That is the split AWS documents for federated
 * users, and it means a handler creating a profile record on first sight of a
 * user runs once for a Google user rather than on every visit.
 *
 * A subject `AdminLinkProviderForUser` linked to a user signs in as that user,
 * and no user of its own is created. The link is looked for before the
 * sign-up and again after `PreSignUp`, because AWS documents that trigger as
 * a place to make the link.
 */
export class SimCognitoFederatedSignIn {
  private readonly triggers: SimCognitoFederatedTriggers;
  private readonly signUp: SimCognitoFederatedSignUp;

  constructor(properties: SimCognitoFederatedSignInProperties) {
    this.triggers = new SimCognitoFederatedTriggers({
      triggers: properties.triggers,
    });
    this.signUp = new SimCognitoFederatedSignUp({
      userFactory: properties.userFactory,
      triggers: this.triggers,
    });
  }

  /**
   * Sign the user signed in at the provider in to the pool.
   */
  async signIn(
    request: SimCognitoFederatedSignInRequest,
  ): Promise<SimCognitoUser> {
    const { pool, provider, externalUser } = request;
    const username = requireSimCognitoUsername(
      `${provider.name}_${externalUser.subject}`,
    );
    const attributes = provider.attributeMapping.attributesFor(externalUser);
    const existing = pool.findUser(username);
    const linked = findSimCognitoLinkedUser(request);

    // A link decides who the subject signs in as, even where a user of the
    // generated name exists that the subject does not hold.
    if (linked === undefined && existing !== undefined) {
      requireSimCognitoSameFederatedIdentity(existing, provider, externalUser);
    }

    const returning = linked ?? existing;

    if (returning !== undefined) {
      return this.returningUser(request, returning, attributes);
    }

    return this.signUp.signUp(request, username, attributes);
  }

  /**
   * Sign in a subject the pool already holds a user for.
   *
   * `PreAuthentication` runs before the mapped attributes are brought up to
   * date, so a handler that refuses the sign-in leaves the user as it was.
   *
   * A disabled user is refused after that trigger and not before it, which is
   * the order the API sign-ins use: real Cognito hands the trigger the user to
   * decide about, and a sign-in the pool is going to refuse reaches it too.
   */
  private async returningUser(
    request: SimCognitoFederatedSignInRequest,
    user: SimCognitoUser,
    attributes: readonly SimCognitoAttributeType[],
  ): Promise<SimCognitoUser> {
    const { pool, client } = request;

    await this.triggers.beforeSignIn({ pool, client, user });

    requireSimCognitoEnabled(user);

    user.updateAttributes(attributes);

    await this.triggers.afterSignIn({ pool, client, user });

    return user;
  }
}
