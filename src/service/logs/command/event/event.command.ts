import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim CloudWatch Logs PutLogEvents command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/PutLogEventsCommand/
 */
export interface SimPutLogEventsCommand {
  readonly input: SimPutLogEventsCommandInput;
}

export interface SimPutLogEventsCommandInput {
  readonly logGroupName?: string | undefined;
  readonly logStreamName?: string | undefined;
  readonly logEvents?: readonly SimLogsInputLogEvent[] | undefined;

  /**
   * Real CloudWatch Logs stopped requiring this in 2023 and ignores whatever
   * is sent, so this takes it and ignores it too.
   */
  readonly sequenceToken?: string | undefined;
}

export interface SimLogsInputLogEvent {
  readonly timestamp?: number | undefined;
  readonly message?: string | undefined;
}

/**
 * Which events of a batch were dropped for being too new or too old.
 *
 * A batch is in ascending order. The new ones are at its end and the old ones
 * at its start, and one index is enough to say how many there were. The two end
 * indexes are exclusive and the start index is inclusive.
 */
export interface SimLogsRejectedLogEventsInfo {
  readonly tooNewLogEventStartIndex?: number | undefined;
  readonly tooOldLogEventEndIndex?: number | undefined;
  readonly expiredLogEventEndIndex?: number | undefined;
}

export interface SimPutLogEventsCommandOutput {
  readonly nextSequenceToken?: string | undefined;
  readonly rejectedLogEventsInfo?: SimLogsRejectedLogEventsInfo | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim CloudWatch Logs GetLogEvents command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/GetLogEventsCommand/
 */
export interface SimGetLogEventsCommand {
  readonly input: SimGetLogEventsCommandInput;
}

export interface SimGetLogEventsCommandInput {
  readonly logGroupName?: string | undefined;

  /** The name or ARN of the log group, in place of `logGroupName`. */
  readonly logGroupIdentifier?: string | undefined;
  readonly logStreamName?: string | undefined;
  readonly startTime?: number | undefined;
  readonly endTime?: number | undefined;
  readonly limit?: number | undefined;
  readonly startFromHead?: boolean | undefined;
  readonly nextToken?: string | undefined;
}

export interface SimGetLogEventsCommandOutput {
  readonly events?: readonly SimLogsOutputLogEvent[] | undefined;
  readonly nextForwardToken?: string | undefined;
  readonly nextBackwardToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

export interface SimLogsOutputLogEvent {
  readonly timestamp: number;
  readonly ingestionTime: number;
  readonly message: string;
}

/**
 * Minimal structural sim CloudWatch Logs FilterLogEvents command.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/cloudwatch-logs/command/FilterLogEventsCommand/
 */
export interface SimFilterLogEventsCommand {
  readonly input: SimFilterLogEventsCommandInput;
}

export interface SimFilterLogEventsCommandInput {
  readonly logGroupName?: string | undefined;

  /** The name or ARN of the log group, in place of `logGroupName`. */
  readonly logGroupIdentifier?: string | undefined;
  readonly logStreamNames?: readonly string[] | undefined;
  readonly logStreamNamePrefix?: string | undefined;
  readonly filterPattern?: string | undefined;
  readonly startTime?: number | undefined;
  readonly endTime?: number | undefined;
  readonly limit?: number | undefined;
  readonly nextToken?: string | undefined;

  /** Left out for the oldest events first. False asks for the newest first. */
  readonly startFromHead?: boolean | undefined;
}

export interface SimFilterLogEventsCommandOutput {
  readonly events?: readonly SimLogsFilteredLogEvent[] | undefined;

  /** Always empty. CloudWatch Logs stopped filling it in 2020. */
  readonly searchedLogStreams?: readonly SimLogsSearchedLogStream[] | undefined;
  readonly nextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}

export interface SimLogsSearchedLogStream {
  readonly logStreamName?: string | undefined;
  readonly searchedCompletely?: boolean | undefined;
}

export interface SimLogsFilteredLogEvent {
  readonly logStreamName: string;
  readonly timestamp: number;
  readonly ingestionTime: number;
  readonly message: string;
  readonly eventId: string;
}
