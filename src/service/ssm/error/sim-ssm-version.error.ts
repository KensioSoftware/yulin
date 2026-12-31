import { SimSsmError } from "./sim-ssm.error.js";

/**
 * Simulated SSM ParameterVersionLabelLimitExceeded error.
 *
 * A parameter version holds at most ten labels.
 */
export class SimSsmParameterVersionLabelLimitExceeded extends SimSsmError {
  public override readonly name = "ParameterVersionLabelLimitExceeded";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM ParameterMaxVersionLimitExceeded error.
 *
 * A parameter keeps its last 100 versions. A write that would drop a labelled
 * version fails this way.
 */
export class SimSsmParameterMaxVersionLimitExceeded extends SimSsmError {
  public override readonly name = "ParameterMaxVersionLimitExceeded";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
