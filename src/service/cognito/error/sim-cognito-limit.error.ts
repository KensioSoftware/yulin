import { SimCognitoError } from "./sim-cognito.error.js";

/**
 * Simulated Cognito LimitExceededException error.
 *
 * Real Cognito answers this when a request would take a resource past one of
 * its quotas, such as a sixth identity linked to one user.
 */
export class SimCognitoLimitExceededException extends SimCognitoError {
  public override readonly name = "LimitExceededException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
