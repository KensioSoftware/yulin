import { requireSimCognitoEnabled } from "../auth/sim-cognito-sign-in.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import type { SimCognitoAttributeType } from "../user/sim-cognito-user-attributes.js";
import type { SimCognitoExternalUser } from "./sim-cognito-external-user.js";
import type { SimCognitoUserPoolIdentityProvider } from "./sim-cognito-user-pool-identity-provider.js";

/**
 * The user of a pool a provider signs in as by a subject, if there is one.
 *
 * That is the federated user created for the subject, or the user
 * `AdminLinkProviderForUser` linked it to. Cognito lets a subject reach one
 * user only, so at most one holds it.
 */
export function findSimCognitoIdentityHolder(
  pool: SimCognitoUserPool,
  providerName: string,
  userId: string,
): SimCognitoUser | undefined {
  return pool.users.find((user) => user.identities.holds(providerName, userId));
}

/**
 * The user a federated sign-in reaches through a link, if the subject it
 * signs in with was linked to one.
 */
export function findSimCognitoLinkedUser(request: {
  readonly pool: SimCognitoUserPool;
  readonly provider: SimCognitoUserPoolIdentityProvider;
  readonly externalUser: SimCognitoExternalUser;
}): SimCognitoUser | undefined {
  return findSimCognitoIdentityHolder(
    request.pool,
    request.provider.name,
    request.externalUser.subject,
  );
}

/**
 * Sign in as the user `PreSignUp` linked the subject to.
 *
 * The user built for the subject is dropped, so the pool never holds it.
 * The mapped attributes reach the linked user, as they do on every sign-in
 * through a link. `PostConfirmation` does not run, because nothing was
 * confirmed, and neither do the authentication triggers. AWS documents no
 * trigger for this sign-in beyond the `PreSignUp` that made the link.
 */
export function signInSimCognitoLinkedAtSignUp(
  linked: SimCognitoUser,
  attributes: readonly SimCognitoAttributeType[],
): SimCognitoUser {
  requireSimCognitoEnabled(linked);
  linked.updateAttributes(attributes);

  return linked;
}
