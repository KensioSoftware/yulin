/**
 * Minimal structural sim Step Functions task token commands.
 *
 * https://docs.aws.amazon.com/step-functions/latest/apireference/API_SendTaskSuccess.html
 */
export interface SimSendTaskSuccessCommandInput {
  readonly taskToken?: string | undefined;

  /**
   * The task's result, as a JSON string.
   */
  readonly output?: string | undefined;
}

export interface SimSendTaskSuccessCommand {
  readonly input: SimSendTaskSuccessCommandInput;
}

export interface SimSendTaskFailureCommandInput {
  readonly taskToken?: string | undefined;
  readonly error?: string | undefined;
  readonly cause?: string | undefined;
}

export interface SimSendTaskFailureCommand {
  readonly input: SimSendTaskFailureCommandInput;
}

export interface SimSendTaskHeartbeatCommandInput {
  readonly taskToken?: string | undefined;
}

export interface SimSendTaskHeartbeatCommand {
  readonly input: SimSendTaskHeartbeatCommandInput;
}

/**
 * What all three answer with, which is nothing.
 */
export type SimSendTaskCommandOutput = Record<string, never>;
