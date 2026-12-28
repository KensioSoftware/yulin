import { SimCognitoError } from "./sim-cognito.error.js";

/**
 * Simulated Cognito UnauthorizedException error.
 *
 * `RevokeToken` answers a client it could not authenticate with this one,
 * where the sign-in operations answer with `NotAuthorizedException`.
 */
export class SimCognitoUnauthorizedException extends SimCognitoError {
  public override readonly name = "UnauthorizedException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Cognito UnsupportedOperationException error.
 *
 * Real Cognito answers `RevokeToken` this way for an app client that has
 * token revocation turned off.
 */
export class SimCognitoUnsupportedOperationException extends SimCognitoError {
  public override readonly name = "UnsupportedOperationException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Cognito UnsupportedTokenTypeException error.
 *
 * Real Cognito answers `RevokeToken` this way for an access or id token.
 */
export class SimCognitoUnsupportedTokenTypeException extends SimCognitoError {
  public override readonly name = "UnsupportedTokenTypeException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
