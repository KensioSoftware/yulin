import { SimCognitoError } from "./sim-cognito.error.js";

/**
 * Simulated Cognito InvalidOAuthFlowException error.
 *
 * Real Cognito reports an app client whose `AllowedOAuthFlows` cannot be used
 * together this way. The client credentials grant is the one that cannot share
 * a client, and it needs a client with a secret.
 */
export class SimCognitoInvalidOAuthFlowException extends SimCognitoError {
  public override readonly name = "InvalidOAuthFlowException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Cognito ScopeDoesNotExistException error.
 *
 * Real Cognito reports an app client allowed a custom scope that none of the
 * pool's resource servers defines this way.
 */
export class SimCognitoScopeDoesNotExistException extends SimCognitoError {
  public override readonly name = "ScopeDoesNotExistException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
