/**
 * One nested block of an aws_cloudwatch_event_target, and the template
 * property it becomes.
 */
export interface TerraformEventTargetBlock {
  readonly block: string;
  readonly property: string;
  readonly names: Readonly<Record<string, string>>;

  /** The value the block is no use without, where it has others too. */
  readonly needs?: string;
}

/**
 * How each nested block of a target is written in a template, with the names
 * of the values inside it.
 */
export const eventTargetBlocks: readonly TerraformEventTargetBlock[] = [
  {
    block: "input_transformer",
    property: "InputTransformer",
    names: { input_paths: "InputPathsMap", input_template: "InputTemplate" },
    needs: "input_template",
  },
  {
    block: "retry_policy",
    property: "RetryPolicy",
    names: {
      maximum_event_age_in_seconds: "MaximumEventAgeInSeconds",
      maximum_retry_attempts: "MaximumRetryAttempts",
    },
  },
  {
    block: "dead_letter_config",
    property: "DeadLetterConfig",
    names: { arn: "Arn" },
  },
  {
    block: "sqs_target",
    property: "SqsParameters",
    names: { message_group_id: "MessageGroupId" },
  },
  {
    block: "kinesis_target",
    property: "KinesisParameters",
    names: { partition_key_path: "PartitionKeyPath" },
  },
];

/**
 * The blocks that configure a target this simulation gives no behaviour to, or
 * one Terraform fills with values a plan does not hold.
 */
export const uncarriedEventTargetBlocks: readonly string[] = [
  "batch_target",
  "ecs_target",
  "http_target",
  "redshift_target",
  "run_command_targets",
  "sagemaker_pipeline_target",
  "appsync_target",
];
