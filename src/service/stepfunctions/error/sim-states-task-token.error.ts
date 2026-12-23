import { SimStepFunctionsError } from "./sim-step-functions.error.js";

/**
 * A task token this simulated Step Functions never handed out.
 */
export class SimStatesInvalidToken extends SimStepFunctionsError {
  public override readonly name = "InvalidToken";

  constructor(message: string) {
    super(message, "States.Runtime");
  }
}

/**
 * A task token whose task is over.
 *
 * The task timed out, was answered already, or belongs to an execution that has
 * stopped. Real Step Functions answers all three with this one.
 */
export class SimStatesTaskTimedOut extends SimStepFunctionsError {
  public override readonly name = "TaskTimedOut";

  constructor(message: string) {
    super(message, "States.Runtime");
  }
}

/**
 * A `SendTaskSuccess` whose output is not JSON.
 */
export class SimStatesInvalidOutput extends SimStepFunctionsError {
  public override readonly name = "InvalidOutput";

  constructor(message: string) {
    super(message, "States.Runtime");
  }
}

/**
 * A request missing something it needs, or carrying a value out of range.
 */
export class SimStatesValidationError extends SimStepFunctionsError {
  public override readonly name = "ValidationException";

  constructor(message: string) {
    super(message, "States.Runtime");
  }
}
