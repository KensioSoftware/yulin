import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import {
  SimCognitoInvalidOAuthFlowException,
  SimCognitoScopeDoesNotExistException,
} from "../../error/sim-cognito-oauth-client.error.js";
import { simCognitoUserPoolAdminScope } from "../token/sim-cognito-access-token.js";

/**
 * The OAuth grants an app client can be allowed, by their `AllowedOAuthFlows`
 * names.
 */
export const simCognitoCodeFlow = "code";
export const simCognitoImplicitFlow = "implicit";
export const simCognitoClientCredentialsFlow = "client_credentials";

const oauthFlows: readonly string[] = [
  simCognitoCodeFlow,
  simCognitoImplicitFlow,
  simCognitoClientCredentialsFlow,
];

/**
 * The scopes a pool defines without a resource server.
 */
const systemScopes: readonly string[] = [
  "openid",
  "email",
  "phone",
  "profile",
  simCognitoUserPoolAdminScope,
];

/**
 * What the app client holding the OAuth settings is, as far as those settings
 * depend on it.
 */
export interface SimCognitoOAuthHolder {
  /** Whether the app client has a secret. */
  readonly hasSecret: boolean;

  /** The pool's resource servers, which define its custom scopes. */
  readonly resourceServers: { defines(scope: string): boolean };
}

/**
 * Whether a scope belongs to Cognito rather than to a resource server.
 */
export function isSimCognitoSystemScope(scope: string): boolean {
  return systemScopes.includes(scope);
}

/**
 * The OAuth grants an app client asked to be able to make.
 *
 * The client credentials grant signs in an application rather than a person,
 * so it needs a client with a secret and cannot share one with the other two.
 */
export function simCognitoRequiredOAuthFlows(
  requested: readonly string[] | undefined,
  holder: SimCognitoOAuthHolder,
): readonly string[] {
  const flows = [...(requested ?? [])];
  const unknown = flows.find((flow) => !oauthFlows.includes(flow));

  if (unknown !== undefined) {
    throw new SimCognitoInvalidParameterException(
      `AllowedOAuthFlows '${unknown}' is not an OAuth flow: the flows are ` +
        `${oauthFlows.join(", ")}.`,
    );
  }

  if (!flows.includes(simCognitoClientCredentialsFlow)) {
    return flows;
  }

  if (flows.some((flow) => flow !== simCognitoClientCredentialsFlow)) {
    throw new SimCognitoInvalidOAuthFlowException(
      "client_credentials flow can not be selected along with code flow or " +
        "implicit flow.",
    );
  }

  if (!holder.hasSecret) {
    throw new SimCognitoInvalidOAuthFlowException(
      "client_credentials flow can not be selected if client does not have " +
        "a client secret.",
    );
  }

  return flows;
}

/**
 * The scopes an app client asked to be able to grant.
 *
 * A custom scope has to be one a resource server of the pool defines already,
 * so a template creates the resource server before the client.
 */
export function simCognitoRequiredOAuthScopes(
  requested: readonly string[] | undefined,
  holder: SimCognitoOAuthHolder,
): readonly string[] {
  const scopes = [...(requested ?? [])];

  for (const scope of scopes) {
    if (
      !isSimCognitoSystemScope(scope) &&
      !holder.resourceServers.defines(scope)
    ) {
      throw new SimCognitoScopeDoesNotExistException(
        `Invalid scope requested: ${scope}. It is not a system scope ` +
          `(${systemScopes.join(", ")}), and no resource server of the pool ` +
          `defines it.`,
      );
    }
  }

  return scopes;
}
