import { isSimCognitoOAuthError } from "../error/sim-cognito-oauth.error.js";
import type { SimCognitoDomainRequest } from "./sim-cognito-domain-request.js";
import { SimCognitoOAuthResponse } from "./sim-cognito-oauth-response.js";
import { SimCognitoTokenRequest } from "./sim-cognito-token-request.js";

interface SimCognitoRefusal {
  readonly error: string;
  readonly error_description: string;
}

const bearerScheme = /^bearer (?<token>\S+)$/iu;

/**
 * The hosted domain's endpoints for a session that already exists: ending it,
 * and reading who is signed in.
 *
 * Unlike the token endpoint, both answer a failed authentication with a 401.
 */
export class SimCognitoSessionRoutes {
  private readonly response = new SimCognitoOAuthResponse();
  private readonly tokenRequest = new SimCognitoTokenRequest();

  private static statusOf(error: unknown): number {
    const unauthenticated =
      isSimCognitoOAuthError(error) &&
      ["invalid_client", "invalid_token"].includes(error.code);

    return unauthenticated ? 401 : 400;
  }

  /**
   * Answer the revoke endpoint, whose success has an empty body.
   */
  async revoke(request: SimCognitoDomainRequest): Promise<Response> {
    try {
      await request.cognito.hostedRevoke(
        request.pool,
        this.tokenRequest.read(request.serviceRequest),
      );

      return new Response(undefined, { status: 200 });
    } catch (error) {
      return this.response.refusedRequest(
        error,
        SimCognitoSessionRoutes.statusOf(error),
      );
    }
  }

  /**
   * Answer the userInfo endpoint, which names its refusal in a
   * `WWW-Authenticate` header as well as in the body.
   */
  async userInfo(request: SimCognitoDomainRequest): Promise<Response> {
    const header =
      request.serviceRequest.request.headers.get("authorization") ?? "";

    try {
      return Response.json(
        await request.cognito.hostedUserInfo(
          request.pool,
          bearerScheme.exec(header)?.groups?.["token"],
        ),
        { headers: { "cache-control": "no-store" } },
      );
    } catch (error) {
      return await this.refusedBearer(error);
    }
  }

  /**
   * Refuse a request a bearer token authorizes, repeating the refusal in the
   * `WWW-Authenticate` header.
   */
  private async refusedBearer(error: unknown): Promise<Response> {
    const refused = this.response.refusedRequest(
      error,
      SimCognitoSessionRoutes.statusOf(error),
    );
    const body = (await refused.clone().json()) as SimCognitoRefusal;

    refused.headers.set(
      "www-authenticate",
      `error="${body.error}", error_description="${body.error_description}"`,
    );

    return refused;
  }
}
