import { SimSqsError } from "./sim-sqs.error.js";

/**
 * Simulated SQS BatchRequestTooLong error.
 *
 * The messages of one batch are held to the size of a single message between
 * them.
 */
export class SimSqsBatchRequestTooLong extends SimSqsError {
  public override readonly name = "BatchRequestTooLong";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SQS OverLimit error.
 *
 * Real SQS reports a permission it has no room for this way. A policy takes 20
 * statements, 50 principals and seven actions in each statement.
 */
export class SimSqsOverLimit extends SimSqsError {
  public override readonly name = "OverLimit";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SQS ResourceNotFoundException error.
 *
 * The message move task operations name queues by ARN, and answer this for an
 * ARN with no queue behind it.
 */
export class SimSqsResourceNotFoundException extends SimSqsError {
  public override readonly name = "ResourceNotFoundException";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
