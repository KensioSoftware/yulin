import { simCfnTagRecord } from "../../../cloudformation/template/value/sim-cfn-tag-record.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * The name the template gives the topic.
 */
export const topicNamePropertyName = "TopicName";

/**
 * The subscriptions declared inside the topic rather than as Resources of their
 * own.
 */
export const topicSubscriptionPropertyName = "Subscription";

/**
 * The tags the topic is created with, as the list CDK writes for
 * `Tags.of(...).add(...)`.
 */
export const topicTagsPropertyName = "Tags";

/**
 * The properties read by the CloudFormation layer itself.
 */
export const templateOnlyPropertyNames: ReadonlySet<string> = new Set([
  topicNamePropertyName,
  topicSubscriptionPropertyName,
  topicTagsPropertyName,
]);

/**
 * The AWS::SNS::Topic properties carrying a topic attribute of the same name.
 *
 * CloudFormation names these exactly as the SNS API names the attributes, so
 * they are handed to CreateTopic, which validates them as it does an SDK
 * caller's.
 */
export const attributePropertyNames: ReadonlySet<string> = new Set([
  "ContentBasedDeduplication",
  "DisplayName",
  "FifoThroughputScope",
  "FifoTopic",
]);

/**
 * The real AWS::SNS::Topic properties simulated SNS does not model, with what
 * is missing from a topic deployed without each of them.
 */
export const unsimulatedPropertyReasons: ReadonlyMap<string, string> = new Map([
  ["ArchivePolicy", "message archiving and replay are not simulated"],
  [
    "DataProtectionPolicy",
    "data protection policies are not simulated, and the topic redacts nothing",
  ],
  [
    "DeliveryStatusLogging",
    "simulated SNS writes no delivery status to CloudWatch Logs",
  ],
  ["KmsMasterKeyId", "simulated SNS does not encrypt messages"],
  [
    "SignatureVersion",
    "every message is signed with signature version 1, the AWS default",
  ],
  ["TracingConfig", "X-Ray tracing is not simulated"],
]);

/**
 * The tags a template declares on a topic, in the list CreateTopic takes.
 */
export function simCfnSnsTopicTags(
  properties: SimCfnTemplateValueRecord,
): { Key: string; Value: string }[] | undefined {
  const tags = simCfnTagRecord(properties["Tags"]);

  return tags === undefined
    ? undefined
    : Object.entries(tags).map(([Key, Value]) => ({ Key, Value }));
}
