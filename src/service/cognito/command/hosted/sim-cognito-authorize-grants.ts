import { SimCognitoOAuthError } from "../../error/sim-cognito-oauth.error.js";
import type { SimCognitoUserPoolClient } from "../../user-pool/client/sim-cognito-user-pool-client.js";
import type { SimCognitoAuthorizeRequest } from "./sim-cognito-authorize-request.js";
import type {
  SimCognitoAuthorizeGrantRequest,
  SimCognitoCodeGrant,
} from "./sim-cognito-code-grant.js";
import type { SimCognitoAuthorizeInput } from "./hosted-auth.command.js";
import { SimCognitoHostedClient } from "./sim-cognito-hosted-client.js";
import type { SimCognitoImplicitGrant } from "./sim-cognito-implicit-grant.js";

/**
 * The response type an authorization code grant asks for.
 */
const codeResponseType = "code";

/**
 * The response type the implicit grant asks for.
 */
const tokenResponseType = "token";

interface SimCognitoAuthorizeGrantsProperties {
  readonly code: SimCognitoCodeGrant;
  readonly implicit: SimCognitoImplicitGrant;
  readonly request: SimCognitoAuthorizeRequest;
}

/**
 * One way of sending a signed-in browser back to the application.
 */
export interface SimCognitoAuthorizeGrant {
  location(request: SimCognitoAuthorizeGrantRequest): Promise<string> | string;
}

/**
 * The two grants the authorize endpoint starts, and which one a request asks
 * for.
 */
export class SimCognitoAuthorizeGrants {
  private readonly code: SimCognitoCodeGrant;
  private readonly implicit: SimCognitoImplicitGrant;
  private readonly request: SimCognitoAuthorizeRequest;
  private readonly hostedClient = new SimCognitoHostedClient();

  constructor(properties: SimCognitoAuthorizeGrantsProperties) {
    this.code = properties.code;
    this.implicit = properties.implicit;
    this.request = properties.request;
  }

  /**
   * The grant a request's `response_type` names, refusing one the app client
   * is not allowed.
   */
  choose(
    client: SimCognitoUserPoolClient,
    input: SimCognitoAuthorizeInput,
  ): SimCognitoAuthorizeGrant {
    if (input.response_type === tokenResponseType) {
      this.hostedClient.requireImplicitGrant(client);

      return this.implicit;
    }

    if (input.response_type === codeResponseType) {
      this.hostedClient.requireCodeGrant(client, true);
      this.request.requireChallengeMethod(input);

      return this.code;
    }

    throw new SimCognitoOAuthError({
      code: "unsupported_response_type",
      description:
        `response_type '${String(input.response_type)}' is not a response ` +
        `type: an authorization code grant asks for '${codeResponseType}' ` +
        `and an implicit grant for '${tokenResponseType}'`,
      redirectable: true,
    });
  }
}
