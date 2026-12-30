import { SimBedrockCommandGroup } from "../sim-bedrock-command-group.js";
import type { SimBedrockRequestOptions } from "../sim-bedrock-request-options.js";
import { simBedrockInvokeServiceTier } from "../sim-bedrock-service-tier.js";
import { SimBedrockUnsimulatedInput } from "../sim-bedrock-unsimulated-input.js";
import type {
  SimInvokeModelCommand,
  SimInvokeModelCommandOutput,
} from "./invoke-model.command.js";
import {
  simBedrockInvokeAccepted,
  simBedrockInvokedBody,
  simBedrockInvokedContentType,
} from "./sim-bedrock-invoked-body.js";
import { simBedrockInvokeModelPrompt } from "./sim-bedrock-invoke-model-prompt.js";

const operation = "InvokeModel";

const unsimulated = new SimBedrockUnsimulatedInput(operation);

/**
 * Handles an InvokeModel command.
 *
 * The response body is the one declared for the request, serialized as JSON.
 * There is no built-in default: a response body is whatever shape the model
 * behind the id uses, and one family's shape served for every other family
 * would be an answer that parses and means nothing.
 */
export class SimBedrockInvokeModelHandler extends SimBedrockCommandGroup {
  /**
   * Invoke a model and answer with the body declared for the request.
   */
  handle(
    command: SimInvokeModelCommand,
    options?: SimBedrockRequestOptions,
  ): SimInvokeModelCommandOutput {
    const { input } = command;

    unsimulated.refuseUnaccepted(input, simBedrockInvokeAccepted);

    const modelId = this.requireModelId(input.modelId, operation);
    const serviceTier = simBedrockInvokeServiceTier(input.serviceTier);

    this.acceptInvocation({ operation, modelId, serviceTier }, options);

    const prompt = simBedrockInvokeModelPrompt(input.body);
    const declared = this.responses.responseFor({ prompt, modelId });

    return {
      body: simBedrockInvokedBody(declared),
      contentType: simBedrockInvokedContentType(input.accept),
      ...(serviceTier !== undefined && { serviceTier }),
      $metadata: {},
    };
  }
}
