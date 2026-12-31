import { SimSsmError } from "./sim-ssm.error.js";

/**
 * Simulated SSM InvalidAllowedPatternException error.
 *
 * The AllowedPattern of a write is not a regular expression.
 */
export class SimSsmInvalidAllowedPatternException extends SimSsmError {
  public override readonly name = "InvalidAllowedPatternException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM InvalidPolicyTypeException error.
 *
 * A policy names a type Parameter Store does not have.
 */
export class SimSsmInvalidPolicyTypeException extends SimSsmError {
  public override readonly name = "InvalidPolicyTypeException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM InvalidPolicyAttributeException error.
 *
 * A policy is missing an attribute its type needs, or holds a malformed one.
 */
export class SimSsmInvalidPolicyAttributeException extends SimSsmError {
  public override readonly name = "InvalidPolicyAttributeException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM IncompatiblePolicyException error.
 *
 * Two policies on one parameter contradict each other, as two expirations do.
 */
export class SimSsmIncompatiblePolicyException extends SimSsmError {
  public override readonly name = "IncompatiblePolicyException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM PoliciesLimitExceededException error.
 *
 * A parameter holds at most ten policies.
 */
export class SimSsmPoliciesLimitExceededException extends SimSsmError {
  public override readonly name = "PoliciesLimitExceededException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
