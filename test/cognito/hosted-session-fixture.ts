/**
 * Requests to the endpoints a hosted domain serves for a session that already
 * exists, which the revoke and userInfo test files share.
 */

import { assertResponseStatus, describeResponse } from "@kensio/smartass";

import { SimAwsHttp } from "../../src/serve/http/sim-aws-http.js";
import {
  simCognitoAuthorizationCode,
  simCognitoCallbackUrl,
  type SimCognitoHostedSetUp,
} from "./federation-fixture.js";

/**
 * The tokens a hosted sign-in answers with.
 */
export interface SimCognitoHostedTokens {
  readonly access_token: string;
  readonly refresh_token: string;
}

/**
 * Post a form to a path of the pool's domain.
 */
export async function simCognitoHostedPost(
  setUp: SimCognitoHostedSetUp,
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<Response> {
  return await new SimAwsHttp({ simAws: setUp.simAws }).fetch(
    `https://${setUp.domainHost}${path}`,
    {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        ...headers,
      },
      body: new URLSearchParams(fields).toString(),
    },
  );
}

/**
 * Sign in at the domain and exchange the code for tokens.
 */
export async function simCognitoHostedSignIn(
  setUp: SimCognitoHostedSetUp,
  scope: string,
): Promise<SimCognitoHostedTokens> {
  const response = await simCognitoHostedPost(setUp, "/oauth2/token", {
    grant_type: "authorization_code",
    client_id: setUp.clientId,
    ...(setUp.clientSecret !== undefined && {
      client_secret: setUp.clientSecret,
    }),
    code: await simCognitoAuthorizationCode(setUp, { scope }),
    redirect_uri: simCognitoCallbackUrl,
  });

  assertResponseStatus(response, 200, await describeResponse(response));

  return (await response.json()) as SimCognitoHostedTokens;
}

/**
 * Read `/oauth2/userInfo` with an access token.
 */
export async function simCognitoUserInfo(
  setUp: SimCognitoHostedSetUp,
  accessToken?: string,
): Promise<Response> {
  return await new SimAwsHttp({ simAws: setUp.simAws }).fetch(
    `https://${setUp.domainHost}/oauth2/userInfo`,
    {
      headers:
        accessToken === undefined
          ? {}
          : { authorization: `Bearer ${accessToken}` },
    },
  );
}

/**
 * The OAuth error code a refusal carries.
 */
export async function simCognitoOAuthErrorIn(
  response: Response,
): Promise<string | undefined> {
  return ((await response.json()) as Record<string, string>)["error"];
}
