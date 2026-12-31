import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimSqsDeadLetterTargets } from "./sim-sqs-dead-letter-targets.js";
import type { SimSqsQueueActivity } from "./sim-sqs-queue-activity.js";
import type { SimSqsQueueAttributes } from "./sim-sqs-queue-attributes.js";
import type { SimSqsQueueName } from "./sim-sqs-queue-name.js";
import type { SimSqsQueueTags } from "./sim-sqs-queue-tags.js";

/**
 * What a queue is made with.
 */
export interface SimSqsQueueProperties {
  readonly name: SimSqsQueueName;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly attributes: SimSqsQueueAttributes;
  readonly createdAt: Date;
  readonly deadLetterTargets: SimSqsDeadLetterTargets;
  readonly activity: SimSqsQueueActivity;
  readonly tags?: SimSqsQueueTags | undefined;
}
