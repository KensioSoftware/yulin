import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import { SimCognitoFederatedIdentity } from "../../user-pool/idp/sim-cognito-federated-identity.js";
import {
  requireSimCognitoLinkDestination,
  requireSimCognitoLinkField,
  requireSimCognitoSubjectAttribute,
  requireSimCognitoUnlinkedSource,
  simCognitoProviderName,
} from "../../user-pool/idp/sim-cognito-link-source.js";
import type { SimCognitoUserPoolIdentityProvider } from "../../user-pool/idp/sim-cognito-user-pool-identity-provider.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoRequestResolver } from "../sim-cognito-request-resolver.js";
import type {
  SimAdminLinkProviderForUserCommand,
  SimAdminLinkProviderForUserCommandOutput,
  SimCognitoProviderUserIdentifierType,
} from "./link-provider.command.js";

interface SimCognitoAdminLinkProviderForUserProperties {
  readonly resolver: SimCognitoRequestResolver;
  readonly clock: SimClock;
}

interface SimCognitoCommandOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The AdminLinkProviderForUser command.
 *
 * It links an external identity that has not signed in yet to a user the pool
 * already holds, so that a sign-in through that provider with that subject
 * signs in as the user instead of creating one. The destination is a local
 * user, named under the provider name `Cognito` by its username, or a
 * federated one, named under its own provider by its subject. The source is
 * named under its provider by its subject, as `Cognito_Subject`.
 *
 * Linking by a mapped attribute other than the subject, which AWS allows for
 * OIDC and SAML providers, is refused as not simulated.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_AdminLinkProviderForUser.html
 */
export class SimCognitoAdminLinkProviderForUser {
  private readonly resolver: SimCognitoRequestResolver;
  private readonly clock: SimClock;

  constructor(properties: SimCognitoAdminLinkProviderForUserProperties) {
    this.resolver = properties.resolver;
    this.clock = properties.clock;
  }

  /**
   * Link the source identity to the destination user.
   */
  handle(
    command: SimAdminLinkProviderForUserCommand,
    options?: SimCognitoCommandOptions,
  ): SimAdminLinkProviderForUserCommandOutput {
    const { input } = command;
    const pool = this.resolver.pool(
      "cognito-idp:AdminLinkProviderForUser",
      input.UserPoolId,
      options,
    );
    const [provider, subject] = this.source(pool, input.SourceUser);
    const destination = requireSimCognitoLinkDestination(
      pool,
      input.DestinationUser,
    );

    requireSimCognitoUnlinkedSource(pool, provider, subject);

    destination.identities.link(
      SimCognitoFederatedIdentity.of(
        provider,
        subject,
        this.clock.now(),
        false,
      ),
      destination.username,
    );

    return { $metadata: {} };
  }

  /**
   * The provider and subject `SourceUser` names.
   */
  private source(
    pool: SimCognitoUserPool,
    source: SimCognitoProviderUserIdentifierType | undefined,
  ): readonly [SimCognitoUserPoolIdentityProvider, string] {
    const providerName = requireSimCognitoLinkField(
      "SourceUser.ProviderName",
      source?.ProviderName,
    );
    if (providerName === simCognitoProviderName) {
      throw new SimCognitoInvalidParameterException(
        "SourceUser must be an identity from an external provider, not a " +
          "user of the pool's own.",
      );
    }

    const subject = requireSimCognitoLinkField(
      "SourceUser.ProviderAttributeValue",
      source?.ProviderAttributeValue,
    );

    const provider = pool.auth.identityProviders.require(providerName);

    requireSimCognitoSubjectAttribute(provider, source?.ProviderAttributeName);

    return [provider, subject];
  }
}
