import {
  SimCognitoInvalidParameterException,
  SimCognitoUserNotFoundException,
} from "../../error/sim-cognito.error.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import type { SimCognitoUser } from "../user/sim-cognito-user.js";
import { requireSimCognitoUsername } from "../user/sim-cognito-username.js";
import { findSimCognitoIdentityHolder } from "./sim-cognito-identity-holder.js";
import type { SimCognitoUserPoolIdentityProvider } from "./sim-cognito-user-pool-identity-provider.js";

/**
 * What `AdminLinkProviderForUser` names a provider's own subject for a person
 * by.
 */
const subjectAttributeName = "Cognito_Subject";

/**
 * What `DestinationUser` names a user of the pool's own by.
 */
export const simCognitoProviderName = "Cognito";

/**
 * Refuse a source identity a user of the pool already signs in with.
 *
 * One that has signed in has a federated user of its own, and AWS refuses
 * to merge it into another, with the message used here. The documented way
 * out is to delete that user first. One already linked to another user is
 * refused too, since a subject signs in as one user only.
 */
export function requireSimCognitoUnlinkedSource(
  pool: SimCognitoUserPool,
  provider: SimCognitoUserPoolIdentityProvider,
  subject: string,
): void {
  const holder = findSimCognitoIdentityHolder(pool, provider.name, subject);

  if (holder === undefined) {
    return;
  }

  if (holder.identities.primary?.isFor(provider.name, subject) === true) {
    throw new SimCognitoInvalidParameterException(
      "Merging is not currently supported, provide a SourceUser that has " +
        "not been registered yet.",
    );
  }

  throw new SimCognitoInvalidParameterException(
    `${provider.name} identity ${subject} is already linked to user ` +
      `${holder.username}.`,
  );
}

/**
 * Refuse a source named by anything but its subject.
 *
 * A social provider is only ever named by `Cognito_Subject`. An OIDC or
 * SAML provider may be named by a mapped attribute on AWS, which this
 * simulation does not model.
 */
export function requireSimCognitoSubjectAttribute(
  provider: SimCognitoUserPoolIdentityProvider,
  attributeName: string | undefined,
): void {
  if (attributeName === subjectAttributeName) {
    return;
  }

  const named = attributeName ?? "nothing";

  if (provider.type.isSaml || provider.type.value === "OIDC") {
    throw new SimCognitoInvalidParameterException(
      `AdminLinkProviderForUser SourceUser.ProviderAttributeName ${named} is ` +
        `not simulated: linking an ${provider.type.value} identity by a ` +
        `mapped attribute rather than by ${subjectAttributeName}.`,
    );
  }

  throw new SimCognitoInvalidParameterException(
    `SourceUser.ProviderAttributeName must be ${subjectAttributeName} for ` +
      `a ${provider.type.value} provider, not ${named}.`,
  );
}

/** A field the request must hold, or a refusal naming it. */
export function requireSimCognitoLinkField(
  field: string,
  value: string | undefined,
): string {
  if (value === undefined || value === "") {
    throw new SimCognitoInvalidParameterException(
      `AdminLinkProviderForUser requires ${field}.`,
    );
  }

  return value;
}

/**
 * The user `DestinationUser` names.
 *
 * Its `ProviderAttributeName` is ignored, as AWS documents.
 */
export function requireSimCognitoLinkDestination(
  pool: SimCognitoUserPool,
  destination:
    | {
        readonly ProviderName?: string | undefined;
        readonly ProviderAttributeValue?: string | undefined;
      }
    | undefined,
): SimCognitoUser {
  const providerName = requireSimCognitoLinkField(
    "DestinationUser.ProviderName",
    destination?.ProviderName,
  );
  const value = requireSimCognitoLinkField(
    "DestinationUser.ProviderAttributeValue",
    destination?.ProviderAttributeValue,
  );

  if (providerName === simCognitoProviderName) {
    return pool.requireUser(requireSimCognitoUsername(value));
  }

  const federated = findSimCognitoIdentityHolder(pool, providerName, value);

  if (federated === undefined) {
    throw new SimCognitoUserNotFoundException(
      `No user signs in through ${providerName} as ${value}.`,
    );
  }

  return federated;
}
