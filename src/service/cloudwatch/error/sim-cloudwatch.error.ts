/**
 * Minimal metadata shape for simulated CloudWatch errors.
 */
export interface SimCloudWatchErrorMetadata {
  readonly httpStatusCode?: number;
}

/**
 * Base class for simulated CloudWatch errors.
 */
export class SimCloudWatchError extends Error {
  constructor(
    message: string,
    public readonly $metadata: SimCloudWatchErrorMetadata = {},
  ) {
    super(message);
  }
}

/**
 * Simulated CloudWatch InvalidParameterValueException error.
 *
 * Real CloudWatch reports a value it cannot accept this way: a reserved
 * namespace, a metric datum carrying no value at all, a period that is not a
 * multiple of sixty. Yulin also uses it for an input real CloudWatch would
 * accept and this simulation does not carry out, with a message saying so,
 * rather than inventing an error name the SDK has never seen.
 */
export class SimCloudWatchInvalidParameterValueException extends SimCloudWatchError {
  public override readonly name = "InvalidParameterValueException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * An input real CloudWatch accepts and this simulation does not carry out.
 *
 * An SDK caller sees an ordinary InvalidParameterValueException whose message
 * names what is missing. CloudFormation tells it apart by its class, and skips
 * the one Resource asking for it.
 */
export class SimCloudWatchUnsimulatedInputException extends SimCloudWatchInvalidParameterValueException {}

/**
 * Simulated CloudWatch MissingRequiredParameterException error.
 *
 * This is what leaving out a parameter the operation cannot run without
 * produces, such as a PutMetricData with no Namespace.
 */
export class SimCloudWatchMissingRequiredParameterException extends SimCloudWatchError {
  public override readonly name = "MissingRequiredParameterException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated CloudWatch InvalidParameterCombinationException error.
 *
 * Real CloudWatch reports parameters that are each valid but cannot be used
 * together this way, such as a time range and period that between them would
 * return more datapoints than one response holds.
 */
export class SimCloudWatchInvalidParameterCombinationException extends SimCloudWatchError {
  public override readonly name = "InvalidParameterCombinationException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated CloudWatch ResourceNotFound error, which SetAlarmState raises for an
 * alarm that does not exist.
 */
export class SimCloudWatchResourceNotFound extends SimCloudWatchError {
  public override readonly name = "ResourceNotFound";

  constructor(message: string) {
    super(message, { httpStatusCode: 404 });
  }
}

/**
 * Simulated CloudWatch ResourceNotFoundException error.
 *
 * The tag commands raise this one. It is a different name from the
 * ResourceNotFound the alarm commands raise, on real CloudWatch too.
 */
export class SimCloudWatchResourceNotFoundException extends SimCloudWatchError {
  public override readonly name = "ResourceNotFoundException";

  constructor(message: string) {
    super(message, { httpStatusCode: 404 });
  }
}

/**
 * Simulated CloudWatch InvalidFormatFault error, for StateReasonData that does
 * not hold JSON.
 */
export class SimCloudWatchInvalidFormatFault extends SimCloudWatchError {
  public override readonly name = "InvalidFormatFault";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated CloudWatch InvalidNextToken error, for a GetMetricData page token
 * this simulation did not issue.
 */
export class SimCloudWatchInvalidNextToken extends SimCloudWatchError {
  public override readonly name = "InvalidNextToken";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated CloudWatch ValidationError, which the alarm commands raise for a
 * request that conflicts with the alarms already there.
 */
export class SimCloudWatchValidationError extends SimCloudWatchError {
  public override readonly name = "ValidationError";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
