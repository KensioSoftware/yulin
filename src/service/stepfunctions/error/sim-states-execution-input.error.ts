import { SimStepFunctionsError } from "./sim-step-functions.error.js";

/**
 * An execution input that is not JSON.
 */
export class SimStatesInvalidExecutionInput extends SimStepFunctionsError {
  public override readonly name = "InvalidExecutionInput";

  constructor(message: string) {
    super(message, "States.Runtime");
  }
}

/**
 * An execution input longer than `StartExecution` takes.
 */
export class SimStatesOversizedInput extends SimStepFunctionsError {
  public override readonly name = "ValidationException";

  constructor(message: string) {
    super(message, "States.DataLimitExceeded");
  }
}
