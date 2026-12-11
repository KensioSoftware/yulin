import type { SimCognitoUserPoolIdentityProvider } from "../../user-pool/idp/sim-cognito-user-pool-identity-provider.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type {
  SimCognitoPageMarkup,
  SimCognitoPageParameters,
} from "./sim-cognito-page-markup.js";
import { simCognitoAuthorizePath } from "./sim-cognito-page-paths.js";

/**
 * One link per identity provider this app client offers, each starting the
 * federated sign-in the authorize endpoint already answers.
 *
 * A provider the client left out of its `SupportedIdentityProviders` is left
 * off the page, because the authorize request the link would make is one that
 * endpoint refuses.
 *
 * Each link names its provider by brand, as "Sign in with Apple". Where two
 * offered providers share a brand, both are named by the provider name the
 * pool gave them, so the two links read differently.
 */
export function simCognitoProviderLinks(
  markup: SimCognitoPageMarkup,
  pool: SimCognitoUserPool,
  parameters: SimCognitoPageParameters,
): string {
  const clientId = parameters["client_id"];
  const client = clientId === undefined ? undefined : pool.findClient(clientId);
  const offered = pool.auth.identityProviders.all.filter(
    (provider) => client?.oauth.allowsIdentityProvider(provider.name) ?? false,
  );

  return offered
    .map((provider) =>
      markup.link(
        simCognitoAuthorizePath,
        { ...parameters, identity_provider: provider.name },
        `Sign in with ${simCognitoLinkLabel(provider, offered)}`,
      ),
    )
    .join("");
}

/**
 * What one provider's link calls it among the providers on the same page.
 */
function simCognitoLinkLabel(
  provider: SimCognitoUserPoolIdentityProvider,
  offered: readonly SimCognitoUserPoolIdentityProvider[],
): string {
  const sharing = offered.filter(
    (other) => other.displayName === provider.displayName,
  );

  return sharing.length > 1 ? provider.name : provider.displayName;
}
