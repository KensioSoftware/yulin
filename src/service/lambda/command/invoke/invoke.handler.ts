import type { CommandHandler } from "../../../../command/command-handler.js";
import type { SimLambdaDestinationTargets } from "../../destination/sim-lambda-destination-targets.js";
import type { SimLambdaEventInvokeConfigStore } from "../../function/event-invoke/sim-lambda-event-invoke-config-store.js";
import { SimLambdaInvocationDispatcher } from "./invoke-dispatcher.js";
import {
  type SimLambdaInvokeOptions,
  SimLambdaInvokeTargets,
  type SimLambdaInvokeTargetsProperties,
} from "./invoke-target.js";
import type {
  SimInvokeCommand,
  SimInvokeCommandOutput,
} from "./invoke.command.js";

interface InvokeCommandHandlerProperties extends SimLambdaInvokeTargetsProperties {
  eventInvokeConfigs?: SimLambdaEventInvokeConfigStore | undefined;
  destinations?: SimLambdaDestinationTargets | undefined;
}

/**
 * Simulated Lambda InvokeCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/lambda/command/InvokeCommand/
 */
export class InvokeCommandHandler implements CommandHandler<
  SimInvokeCommand,
  SimInvokeCommandOutput
> {
  private readonly targets: SimLambdaInvokeTargets;
  private readonly dispatcher: SimLambdaInvocationDispatcher;

  constructor(properties: InvokeCommandHandlerProperties) {
    this.targets = new SimLambdaInvokeTargets(properties);
    this.dispatcher = new SimLambdaInvocationDispatcher(properties);
  }

  /**
   * Invoke a sim Lambda function, or the version a qualifier names.
   */
  async handle(
    command: SimInvokeCommand,
    options?: SimLambdaInvokeOptions,
  ): Promise<SimInvokeCommandOutput> {
    const { simFunction, qualifier, invokedFunctionArn } =
      await this.targets.require(command.input, options);

    return await this.dispatcher.dispatch(
      simFunction,
      command,
      qualifier,
      invokedFunctionArn,
    );
  }
}
