import { assertDefined } from "../../../../util/type-guard/defined.js";
import { requireLambdaEnvironmentVariables } from "../../function/environment/lambda-environment-variables.js";
import { requireLambdaDeadLetterTarget } from "../../function/event-invoke/lambda-dead-letter-target.js";
import type { SimLambdaFunctionConfigurationUpdate } from "../../function/sim-lambda-function-reconfiguration.js";
import type { SimUpdateFunctionConfigurationCommand } from "./update-function-configuration.command.js";
import {
  requireLambdaFunctionSettings,
  type SimLambdaFunctionSettingsChange,
} from "../../function/settings/sim-lambda-function-settings.js";
import { requireLambdaFunctionBounds } from "../function/function-input-constraints.js";
import { refuseUnsimulatedFunctionInput } from "../function/function-input-refusals.js";

/**
 * Validated UpdateFunctionConfiguration input, as a settings change the
 * function model can apply.
 *
 * The function's name comes back beside the change, because the change itself
 * says nothing about which function it is for.
 */
export interface UpdateFunctionConfigurationInput {
  readonly name: string;
  readonly update: SimLambdaFunctionConfigurationUpdate;
  readonly settings: SimLambdaFunctionSettingsChange;
  /** The revision the function has to be at for the change to apply. */
  readonly revisionId: string | undefined;
}

/**
 * Require the AWS-required UpdateFunctionConfiguration input fields, and
 * validate the environment variables the request declares.
 *
 * An omitted `Environment` leaves the function's variables alone. One that is
 * present replaces them, so it is validated the way CreateFunction validates
 * the same member, down to the reserved names.
 */
export function requireUpdateFunctionConfigurationInput(
  command: SimUpdateFunctionConfigurationCommand,
  regionName: string,
): UpdateFunctionConfigurationInput {
  const { input } = command;
  assertDefined(
    input.FunctionName,
    "UpdateFunctionConfigurationCommand.input.FunctionName required",
  );
  refuseUnsimulatedFunctionInput(input);
  requireLambdaFunctionBounds(input);

  return {
    name: input.FunctionName,
    revisionId: input.RevisionId,
    update: {
      roleArn: input.Role,
      handlerName: input.Handler,
      runtimeName: input.Runtime,
      description: input.Description,
      timeoutSeconds: input.Timeout,
      memorySizeMb: input.MemorySize,
      environmentVariables:
        input.Environment === undefined
          ? undefined
          : requireLambdaEnvironmentVariables(input.Environment),
      deadLetterTargetArn: requireLambdaDeadLetterTarget(
        input.DeadLetterConfig,
      ),
    },
    settings: requireLambdaFunctionSettings(input, regionName),
  };
}
