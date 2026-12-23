/**
 * The topic the subscription belongs to, as an ARN.
 */
export const subscriptionTopicArnPropertyName = "TopicArn";

/**
 * How the subscription is delivered to.
 */
export const subscriptionProtocolPropertyName = "Protocol";

/**
 * What the subscription is delivered to, which is a queue ARN, a function ARN
 * or a phone number for the three protocols simulated.
 */
export const subscriptionEndpointPropertyName = "Endpoint";

/**
 * The three properties naming the subscription itself, which the
 * CloudFormation layer reads rather than handing on as attributes.
 */
export const subscriptionPropertyNames: ReadonlySet<string> = new Set([
  subscriptionTopicArnPropertyName,
  subscriptionProtocolPropertyName,
  subscriptionEndpointPropertyName,
]);

/**
 * The AWS::SNS::Subscription properties carrying a subscription attribute of
 * the same name.
 *
 * CloudFormation names these exactly as the SNS API names the attributes, so
 * they are handed to Subscribe, which validates them as it does an SDK
 * caller's.
 */
export const attributePropertyNames: ReadonlySet<string> = new Set([
  "FilterPolicy",
  "FilterPolicyScope",
  "RawMessageDelivery",
  "RedrivePolicy",
]);

/**
 * The real AWS::SNS::Subscription properties simulated SNS does not model, with
 * what is missing from a subscription deployed without each of them.
 */
export const unsimulatedPropertyReasons: ReadonlyMap<string, string> = new Map([
  ["DeliveryPolicy", "delivery retry policies are not simulated"],
  [
    "Region",
    "a subscription is created in the Region its topic ARN names, whatever " +
      "this says",
  ],
  ["ReplayPolicy", "message archiving and replay are not simulated"],
  [
    "SubscriptionRoleArn",
    "it applies to Amazon Data Firehose delivery, which is not simulated",
  ],
]);
