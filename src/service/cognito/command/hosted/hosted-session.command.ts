/**
 * The `/oauth2/revoke` request fields this simulation reads.
 *
 * `revoke_associated_sessions` is left out because it ends an SSO session on a
 * pool with session tracking, which is not simulated.
 *
 * https://docs.aws.amazon.com/cognito/latest/developerguide/revocation-endpoint.html
 */
export interface SimCognitoRevokeInput {
  readonly token?: string | undefined;
  readonly client_id?: string | undefined;
  readonly client_secret?: string | undefined;
}

/**
 * What `/oauth2/userInfo` answers with: the user's `sub` and `username`, and
 * the attributes its access token's scopes reach. Every value is a string,
 * `email_verified` included, as real Cognito returns them.
 *
 * https://docs.aws.amazon.com/cognito/latest/developerguide/userinfo-endpoint.html
 */
export type SimCognitoUserInfoOutput = Readonly<Record<string, string>>;
