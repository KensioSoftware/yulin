import { SimSsmError } from "./sim-ssm.error.js";

/**
 * Simulated SSM InvalidFilterKey error.
 *
 * A filter names a key the operation cannot filter by.
 */
export class SimSsmInvalidFilterKey extends SimSsmError {
  public override readonly name = "InvalidFilterKey";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM InvalidFilterOption error.
 *
 * A filter names a comparison its key does not take.
 */
export class SimSsmInvalidFilterOption extends SimSsmError {
  public override readonly name = "InvalidFilterOption";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM InvalidFilterValue error.
 *
 * A filter carries no values, or one its key cannot hold.
 */
export class SimSsmInvalidFilterValue extends SimSsmError {
  public override readonly name = "InvalidFilterValue";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}

/**
 * Simulated SSM InvalidNextToken error.
 *
 * A listing was asked to carry on from a token it never issued.
 */
export class SimSsmInvalidNextToken extends SimSsmError {
  public override readonly name = "InvalidNextToken";

  constructor(message: string) {
    super(message, { httpStatusCode: 400 });
  }
}
