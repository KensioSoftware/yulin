import {
  SimStatesInvalidToken,
  SimStatesTaskTimedOut,
  SimStatesValidationError,
} from "../../error/sim-states-task-token.error.js";
import type { SimStatesTaskHold } from "../../task/hold/sim-states-task-hold.js";
import type { SimStatesTaskTokens } from "../../task/hold/sim-states-task-tokens.js";
import type { SimStepFunctionsAuthorizer } from "../authorize/sim-step-functions-authorizer.js";
import type { SimStepFunctionsRequestOptions } from "../sim-step-functions-request-options.js";

interface SimStatesTaskTokenLookupProperties {
  readonly tokens: SimStatesTaskTokens;
  readonly authorizer: SimStepFunctionsAuthorizer;
}

/**
 * Finds the attempt a task token answers for, on behalf of a caller.
 */
export class SimStatesTaskTokenLookup {
  readonly #tokens: SimStatesTaskTokens;
  readonly #authorizer: SimStepFunctionsAuthorizer;

  constructor(properties: SimStatesTaskTokenLookupProperties) {
    this.#tokens = properties.tokens;
    this.#authorizer = properties.authorizer;
  }

  /**
   * The attempt a token answers for, where the caller may answer it and it is
   * still waiting.
   */
  open(
    operation: string,
    token: string | undefined,
    options: SimStepFunctionsRequestOptions | undefined,
  ): SimStatesTaskHold {
    if (token === undefined || token === "") {
      throw new SimStatesValidationError(`${operation} needs a taskToken.`);
    }

    const entry = this.#tokens.find(token);

    if (entry === undefined) {
      throw new SimStatesInvalidToken(
        `Invalid Token: ${operation} was given a task token no task here is ` +
          "waiting for.",
      );
    }

    this.#authorizer.authorizeStateMachineArn(
      `states:${operation}`,
      entry.stateMachineArn,
      options?.caller,
    );

    if (!entry.hold.isOpen) {
      throw new SimStatesTaskTimedOut(
        "Task Timed Out: the task this token belongs to has already ended.",
      );
    }

    return entry.hold;
  }
}
