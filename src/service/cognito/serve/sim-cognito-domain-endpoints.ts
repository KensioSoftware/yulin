import { SimCognitoManagedLogin } from "./page/sim-cognito-managed-login.js";
import { simCognitoAuthorizePath } from "./page/sim-cognito-page-paths.js";
import { SimCognitoAuthorizeRoute } from "./sim-cognito-authorize-route.js";
import type { SimCognitoDomainRequest } from "./sim-cognito-domain-request.js";
import { SimCognitoOAuthResponse } from "./sim-cognito-oauth-response.js";
import { SimCognitoSessionCookie } from "./sim-cognito-session-cookie.js";
import { SimCognitoSessionRoutes } from "./sim-cognito-session-routes.js";
import { SimCognitoTokenRequest } from "./sim-cognito-token-request.js";

/**
 * The remaining paths a hosted domain serves.
 */
const tokenPath = "/oauth2/token";
const revokePath = "/oauth2/revoke";
const userInfoPath = "/oauth2/userInfo";
const logoutPath = "/logout";

/**
 * The methods a page takes, which is both of them, because a form is fetched
 * and then posted back.
 */
const pageMethods = "GET, POST";

export type { SimCognitoDomainRequest } from "./sim-cognito-domain-request.js";

/**
 * The endpoints and pages a pool's hosted domain serves.
 *
 * The token, revoke, userInfo and logout endpoints take one HTTP method each,
 * as real Cognito's do. The authorize endpoint takes the post of the sign-in
 * form it serves as well as the get an application sends the browser on, and so
 * do the two pages reached from that form.
 */
export class SimCognitoDomainEndpoints {
  private readonly response = new SimCognitoOAuthResponse();
  private readonly tokenRequest = new SimCognitoTokenRequest();
  private readonly pages = new SimCognitoManagedLogin();
  private readonly sessionCookie = new SimCognitoSessionCookie();
  private readonly sessionRoutes = new SimCognitoSessionRoutes();
  private readonly authorizeRoute = new SimCognitoAuthorizeRoute();

  /**
   * Answer a request that reached the domain's hostname.
   */
  async handleRequest(request: SimCognitoDomainRequest): Promise<Response> {
    const { pathname } = request.url;

    if (pathname === simCognitoAuthorizePath) {
      return await this.authorize(request);
    }

    if (pathname === tokenPath) {
      return this.response.crossOrigin(await this.token(request));
    }

    if (pathname === revokePath) {
      return this.response.crossOrigin(
        await this.answered(request, "POST", async () =>
          this.sessionRoutes.revoke(request),
        ),
      );
    }

    if (pathname === userInfoPath) {
      return this.response.crossOrigin(
        await this.answered(request, "GET", async () =>
          this.sessionRoutes.userInfo(request),
        ),
      );
    }

    if (pathname === logoutPath) {
      return await this.logout(request);
    }

    if (SimCognitoManagedLogin.servesPage(pathname)) {
      return await this.answered(request, pageMethods, async () =>
        this.pages.handlePage(request),
      );
    }

    return this.response.noSuchEndpoint(pathname);
  }

  /**
   * Answer the pool's authorize endpoint, which takes the post of the sign-in
   * form it serves as well as the get an application sends the browser on.
   */
  private async authorize(request: SimCognitoDomainRequest): Promise<Response> {
    return await this.answered(request, pageMethods, async () =>
      this.authorizeRoute.handle(request),
    );
  }

  /**
   * Exchange an authorization code or a refresh token for tokens.
   */
  private async token(request: SimCognitoDomainRequest): Promise<Response> {
    return await this.answered(request, "POST", async () => {
      try {
        return this.response.tokens(
          await request.cognito.hostedToken(
            request.pool,
            this.tokenRequest.read(request.serviceRequest),
          ),
        );
      } catch (error) {
        return this.response.refusedRequest(error);
      }
    });
  }

  /**
   * End the browser's managed login session and send it to the application's
   * sign-out page.
   */
  private async logout(request: SimCognitoDomainRequest): Promise<Response> {
    const parameters = Object.fromEntries(request.url.searchParams);

    return await this.answered(request, "GET", async () => {
      try {
        return this.response.redirect(
          await request.cognito.hostedSignOut(
            request.pool,
            parameters,
            this.sessionCookie.read(request.serviceRequest.request),
          ),
        );
      } catch (error) {
        return this.response.refusedRequest(error);
      }
    });
  }

  /**
   * Answer a request that used a method its endpoint takes.
   */
  private async answered(
    request: SimCognitoDomainRequest,
    allowed: string,
    answer: () => Promise<Response>,
  ): Promise<Response> {
    const requested = request.serviceRequest.request.method;

    if (!allowed.split(", ").includes(requested)) {
      return this.response.notAllowed(requested, allowed);
    }

    return await answer();
  }
}
