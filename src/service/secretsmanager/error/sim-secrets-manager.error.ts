/**
 * Minimal metadata shape for simulated Secrets Manager errors.
 */
export interface SimSecretsManagerErrorMetadata {
  readonly httpStatusCode?: number;
}

/**
 * Base class for simulated Secrets Manager errors.
 */
export class SimSecretsManagerError extends Error {
  constructor(
    message: string,
    public readonly $metadata: SimSecretsManagerErrorMetadata = {},
  ) {
    super(message);
  }
}

/**
 * Simulated Secrets Manager ResourceNotFoundException error.
 *
 * Real Secrets Manager reports an unknown secret, an unknown version, and a
 * secret belonging to another Account or Region all this way.
 */
export class SimSecretsManagerResourceNotFoundException extends SimSecretsManagerError {
  public override readonly name = "ResourceNotFoundException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager ResourceExistsException error.
 *
 * Real Secrets Manager uses this for a secret name already in use and for a
 * version id already used by a different value.
 */
export class SimSecretsManagerResourceExistsException extends SimSecretsManagerError {
  public override readonly name = "ResourceExistsException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager InvalidRequestException error.
 *
 * This is the failure a secret's state produces rather than its input: reading
 * or writing a secret that is scheduled for deletion, or deleting one twice.
 */
export class SimSecretsManagerInvalidRequestException extends SimSecretsManagerError {
  public override readonly name = "InvalidRequestException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager EncryptionFailure error.
 *
 * Real Secrets Manager reports a KMS key it cannot encrypt a new version with
 * this way, whether the key is missing, disabled or pending deletion. A
 * caller not allowed to use the key is denied by KMS instead, and that denial
 * passes through as itself.
 */
export class SimSecretsManagerEncryptionFailure extends SimSecretsManagerError {
  public override readonly name = "EncryptionFailure";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager DecryptionFailure error.
 *
 * The counterpart of EncryptionFailure, for a version whose key can no longer
 * decrypt it.
 */
export class SimSecretsManagerDecryptionFailure extends SimSecretsManagerError {
  public override readonly name = "DecryptionFailure";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Thrown when a request would take a secret past one of its quotas.
 */
export class SimSecretsManagerLimitExceededException extends SimSecretsManagerError {
  public override readonly name = "LimitExceededException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager InvalidParameterException error.
 *
 * This is the failure a malformed or contradictory request input produces,
 * such as both SecretString and SecretBinary, or a recovery window alongside
 * ForceDeleteWithoutRecovery.
 */
export class SimSecretsManagerInvalidParameterException extends SimSecretsManagerError {
  public override readonly name = "InvalidParameterException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager InvalidNextTokenException error.
 *
 * A listing answers this way to a NextToken it did not issue.
 */
export class SimSecretsManagerInvalidNextTokenException extends SimSecretsManagerError {
  public override readonly name = "InvalidNextTokenException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager MalformedPolicyDocumentException error.
 *
 * A resource policy IAM could not read is refused when it is attached.
 */
export class SimSecretsManagerMalformedPolicyDocumentException extends SimSecretsManagerError {
  public override readonly name = "MalformedPolicyDocumentException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager PublicPolicyException error.
 *
 * A resource policy granting broad access is refused when the request sets
 * BlockPublicPolicy.
 */
export class SimSecretsManagerPublicPolicyException extends SimSecretsManagerError {
  public override readonly name = "PublicPolicyException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated Secrets Manager AccessDeniedException error.
 *
 * RotateSecret answers this way when Secrets Manager cannot invoke the
 * rotation function. A caller lacking an IAM permission is denied by simulated
 * IAM instead.
 */
export class SimSecretsManagerAccessDeniedException extends SimSecretsManagerError {
  public override readonly name = "AccessDeniedException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * The denial for a rotation function the simulation does not hold.
 *
 * An SDK caller sees the same AccessDeniedException as for a function whose
 * policy refuses Secrets Manager. CloudFormation tells the two apart, because
 * a Stack may name a function the simulation could not deploy.
 */
export class SimSecretsManagerRotationFunctionMissing extends SimSecretsManagerAccessDeniedException {}

/**
 * The refusal of a rotation schedule real Secrets Manager accepts and this
 * simulation cannot follow.
 */
export class SimSecretsManagerUnsimulatedScheduleException extends SimSecretsManagerInvalidParameterException {}
