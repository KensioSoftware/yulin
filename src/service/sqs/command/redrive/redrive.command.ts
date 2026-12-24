import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim SQS ListDeadLetterSourceQueues command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/ListDeadLetterSourceQueuesCommand/
 */
export interface SimListDeadLetterSourceQueuesCommand {
  readonly input: SimListDeadLetterSourceQueuesCommandInput;
}

export interface SimListDeadLetterSourceQueuesCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly MaxResults?: number | undefined;
  readonly NextToken?: string | undefined;
}

export interface SimListDeadLetterSourceQueuesCommandOutput {
  /** The SQS API names this field in lower case, unlike every other one. */
  readonly queueUrls: string[] | undefined;
  readonly NextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SQS StartMessageMoveTask command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/StartMessageMoveTaskCommand/
 */
export interface SimStartMessageMoveTaskCommand {
  readonly input: SimStartMessageMoveTaskCommandInput;
}

export interface SimStartMessageMoveTaskCommandInput {
  readonly SourceArn?: string | undefined;
  readonly DestinationArn?: string | undefined;
  readonly MaxNumberOfMessagesPerSecond?: number | undefined;
}

export interface SimStartMessageMoveTaskCommandOutput {
  readonly TaskHandle?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SQS CancelMessageMoveTask command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/CancelMessageMoveTaskCommand/
 */
export interface SimCancelMessageMoveTaskCommand {
  readonly input: SimCancelMessageMoveTaskCommandInput;
}

export interface SimCancelMessageMoveTaskCommandInput {
  readonly TaskHandle?: string | undefined;
}

export interface SimCancelMessageMoveTaskCommandOutput {
  readonly ApproximateNumberOfMessagesMoved?: number | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SQS ListMessageMoveTasks command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/ListMessageMoveTasksCommand/
 */
export interface SimListMessageMoveTasksCommand {
  readonly input: SimListMessageMoveTasksCommandInput;
}

export interface SimListMessageMoveTasksCommandInput {
  readonly SourceArn?: string | undefined;
  readonly MaxResults?: number | undefined;
}

/**
 * One message move task as ListMessageMoveTasks reports it.
 */
export interface SimSqsMessageMoveTaskEntry {
  /** Only a running task reports its handle, as on real SQS. */
  readonly TaskHandle?: string | undefined;
  readonly Status: string;
  readonly SourceArn: string;
  readonly DestinationArn?: string | undefined;
  readonly MaxNumberOfMessagesPerSecond?: number | undefined;
  readonly ApproximateNumberOfMessagesMoved: number;
  readonly ApproximateNumberOfMessagesToMove: number;
  readonly FailureReason?: string | undefined;
  readonly StartedTimestamp: number;
}

export interface SimListMessageMoveTasksCommandOutput {
  readonly Results?: SimSqsMessageMoveTaskEntry[] | undefined;
  readonly $metadata: SimResponseMetadata;
}
