import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimSqsBatchResultErrorEntry } from "./send.command.js";

/**
 * Minimal structural sim SQS DeleteMessage command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/DeleteMessageCommand/
 */
export interface SimDeleteMessageCommand {
  readonly input: SimDeleteMessageCommandInput;
}

export interface SimDeleteMessageCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly ReceiptHandle?: string | undefined;
}

export interface SimDeleteMessageCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * One entry of a DeleteMessageBatch request.
 */
export interface SimSqsDeleteMessageBatchEntry {
  readonly Id?: string | undefined;
  readonly ReceiptHandle?: string | undefined;
}

/**
 * Minimal structural sim SQS DeleteMessageBatch command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/DeleteMessageBatchCommand/
 */
export interface SimDeleteMessageBatchCommand {
  readonly input: SimDeleteMessageBatchCommandInput;
}

export interface SimDeleteMessageBatchCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly Entries?: readonly SimSqsDeleteMessageBatchEntry[] | undefined;
}

export interface SimSqsDeleteMessageBatchResultEntry {
  readonly Id: string;
}

export interface SimDeleteMessageBatchCommandOutput {
  readonly Successful?:
    | readonly SimSqsDeleteMessageBatchResultEntry[]
    | undefined;
  readonly Failed?: readonly SimSqsBatchResultErrorEntry[] | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim SQS ChangeMessageVisibility command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/ChangeMessageVisibilityCommand/
 */
export interface SimChangeMessageVisibilityCommand {
  readonly input: SimChangeMessageVisibilityCommandInput;
}

/**
 * The change fields shared by ChangeMessageVisibility and one
 * ChangeMessageVisibilityBatch entry.
 */
export interface SimSqsVisibilityChange {
  readonly ReceiptHandle?: string | undefined;
  readonly VisibilityTimeout?: number | undefined;
}

export interface SimChangeMessageVisibilityCommandInput extends SimSqsVisibilityChange {
  readonly QueueUrl?: string | undefined;
}

export interface SimChangeMessageVisibilityCommandOutput {
  readonly $metadata: SimResponseMetadata;
}

/**
 * One entry of a ChangeMessageVisibilityBatch request.
 */
export interface SimSqsChangeVisibilityBatchEntry extends SimSqsVisibilityChange {
  readonly Id?: string | undefined;
}

/**
 * Minimal structural sim SQS ChangeMessageVisibilityBatch command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/sqs/command/ChangeMessageVisibilityBatchCommand/
 */
export interface SimChangeMessageVisibilityBatchCommand {
  readonly input: SimChangeMessageVisibilityBatchCommandInput;
}

export interface SimChangeMessageVisibilityBatchCommandInput {
  readonly QueueUrl?: string | undefined;
  readonly Entries?: readonly SimSqsChangeVisibilityBatchEntry[] | undefined;
}

export interface SimSqsChangeVisibilityBatchResultEntry {
  readonly Id: string;
}

export interface SimChangeMessageVisibilityBatchCommandOutput {
  readonly Successful?:
    | readonly SimSqsChangeVisibilityBatchResultEntry[]
    | undefined;
  readonly Failed?: readonly SimSqsBatchResultErrorEntry[] | undefined;
  readonly $metadata: SimResponseMetadata;
}
