import type { CommandHandler } from "../../../../../command/command-handler.js";
import { SimLambdaInvalidParameterValueException } from "../../../error/sim-lambda.error.js";
import {
  type SimLambdaInvokeOptions,
  SimLambdaInvokeTargets,
  type SimLambdaInvokeTargetsProperties,
} from "../invoke-target.js";
import { simLambdaStreamedResponse } from "./invoke-streamed-response.js";
import type {
  SimInvokeWithResponseStreamCommand,
  SimInvokeWithResponseStreamCommandOutput,
} from "./invoke-with-response-stream.command.js";

/** The invocation types a streamed invocation takes. */
const invocationTypes: ReadonlySet<string> = new Set([
  "RequestResponse",
  "DryRun",
]);

/**
 * Simulated Lambda InvokeWithResponseStreamCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/lambda/command/InvokeWithResponseStreamCommand/
 */
export class InvokeWithResponseStreamCommandHandler implements CommandHandler<
  SimInvokeWithResponseStreamCommand,
  SimInvokeWithResponseStreamCommandOutput
> {
  private readonly targets: SimLambdaInvokeTargets;

  constructor(properties: SimLambdaInvokeTargetsProperties) {
    this.targets = new SimLambdaInvokeTargets(properties);
  }

  /**
   * Invoke a sim Lambda function and stream its response back.
   */
  async handle(
    { input }: SimInvokeWithResponseStreamCommand,
    options?: SimLambdaInvokeOptions,
  ): Promise<SimInvokeWithResponseStreamCommandOutput> {
    const { InvocationType: type = "RequestResponse" } = input;

    if (!invocationTypes.has(type)) {
      throw new SimLambdaInvalidParameterValueException(
        `InvokeWithResponseStream does not take the InvocationType ${type}. ` +
          `Valid invocation types are ${[...invocationTypes].join(" and ")}.`,
      );
    }

    const { simFunction, invokedFunctionArn } = await this.targets.require(
      input,
      options,
    );

    return type === "DryRun"
      ? { $metadata: {}, StatusCode: 204 }
      : await simLambdaStreamedResponse(simFunction, input, invokedFunctionArn);
  }
}
