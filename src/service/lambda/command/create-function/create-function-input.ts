import { assertDefined } from "../../../../util/type-guard/defined.js";
import {
  requireLambdaCodeSource,
  type SimLambdaCodeSource,
} from "../../function/code/lambda-code-source.js";
import { requireLambdaEnvironmentVariables } from "../../function/environment/lambda-environment-variables.js";
import { requireLambdaDeadLetterTarget } from "../../function/event-invoke/lambda-dead-letter-target.js";
import { SimLambdaFunctionTags } from "../../function/tags/sim-lambda-function-tags.js";
import { requireLambdaArchitecture } from "../../function/settings/sim-lambda-architecture.js";
import {
  requireLambdaFunctionSettings,
  simLambdaChangedSettings,
  simLambdaDefaultSettings,
  type SimLambdaFunctionSettings,
} from "../../function/settings/sim-lambda-function-settings.js";
import { requireLambdaEnum } from "../../function/settings/sim-lambda-validated-member.js";
import { requireLambdaFunctionBounds } from "../function/function-input-constraints.js";
import { refuseUnsimulatedFunctionInput } from "../function/function-input-refusals.js";
import type { SimCreateFunctionCommand } from "./create-function.command.js";

/**
 * Validated CreateFunction input, in sim Lambda function model terms.
 */
export interface CreateFunctionInput {
  name: string;
  roleArn: string;
  codeSource: SimLambdaCodeSource;
  handlerName: string | undefined;
  runtimeName: string | undefined;
  description: string | undefined;
  timeoutSeconds: number | undefined;
  memorySizeMb: number | undefined;
  environmentVariables: ReadonlyMap<string, string>;
  deadLetterTargetArn: string | undefined;
  /**
   * The tags the function is created with, checked against the limits real
   * Lambda puts on them before the function exists.
   */
  tags: SimLambdaFunctionTags;
  settings: SimLambdaFunctionSettings;
  /** Whether to publish the new function as version 1. */
  publish: boolean;
}

/**
 * Require the AWS-required CreateFunction input fields, and validate the
 * function code input into a sim Lambda code source.
 */
export function requireCreateFunctionInput(
  command: SimCreateFunctionCommand,
): CreateFunctionInput {
  const { input } = command;
  assertDefined(
    input.FunctionName,
    "CreateFunctionCommand.input.FunctionName required",
  );
  assertDefined(input.Role, "CreateFunctionCommand.input.Role required");
  refuseUnsimulatedFunctionInput(input);
  refuseUnsimulatedFunctionInput(input.Code ?? {});
  requireLambdaFunctionBounds(input);

  const codeSource = requireLambdaCodeSource(input.Code);

  return {
    name: input.FunctionName,
    roleArn: input.Role,
    codeSource,
    handlerName: input.Handler,
    runtimeName: input.Runtime,
    description: input.Description,
    timeoutSeconds: input.Timeout,
    memorySizeMb: input.MemorySize,
    environmentVariables: requireLambdaEnvironmentVariables(input.Environment),
    deadLetterTargetArn: requireLambdaDeadLetterTarget(input.DeadLetterConfig),
    tags: tagsIn(input.Tags),
    settings: {
      ...simLambdaChangedSettings(
        simLambdaDefaultSettings(input.FunctionName),
        requireLambdaFunctionSettings(input),
      ),
      architecture: requireLambdaArchitecture(input.Architectures) ?? "x86_64",
      packageType:
        requireLambdaEnum("packageType", input.PackageType, ["Zip", "Image"]) ??
        (codeSource.kind === "container-image" ? "Image" : "Zip"),
    },
    publish: input.Publish ?? false,
  };
}

function tagsIn(
  requested: Readonly<Record<string, string>> | undefined,
): SimLambdaFunctionTags {
  const tags = new SimLambdaFunctionTags();
  tags.tag(requested);

  return tags;
}
