import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnPropertyIgnorer } from "../../../cloudformation/resource/ignore/sim-cfn-ignored-property.type.js";
import type { SimSns } from "../../sim-sns.js";
import { simSnsUnsimulatedProtocolReason } from "../../subscription/sim-sns-subscription-protocol.js";
import type { SimSnsTopic } from "../../topic/sim-sns-topic.js";
import type { SimCfnSnsInlineSubscription } from "./sim-cfn-sns-inline-subscriptions.js";
import { topicSubscriptionPropertyName } from "./sim-cfn-sns-topic-property-names.js";

interface SimCfnSnsInlineSubscribeProperties {
  readonly sns: SimSns;
  readonly resource: SimCfnPropertyIgnorer;
  readonly topic: SimSnsTopic;
  readonly subscriptions: readonly SimCfnSnsInlineSubscription[];
  readonly options: SimCfnResourceCallerOptions | undefined;
}

/**
 * Subscribe everything a topic's own `Subscription` list declares.
 *
 * The entries go through Subscribe one after another, and a refused entry fails
 * the Resource with the earlier ones already subscribed. An entry over a
 * protocol simulated SNS does not deliver over is recorded and left out.
 */
export async function subscribeSimCfnSnsInline(
  properties: SimCfnSnsInlineSubscribeProperties,
): Promise<void> {
  const { sns, resource, topic, subscriptions, options } = properties;

  for (const [index, { protocol, endpoint }] of subscriptions.entries()) {
    const unsimulated = simSnsUnsimulatedProtocolReason(protocol);

    if (unsimulated !== undefined) {
      resource.ignoreProperty(
        `${topicSubscriptionPropertyName}.${String(index)}`,
        unsimulated,
      );
      continue;
    }

    // oxlint-disable-next-line no-await-in-loop -- one entry at a time, so a refused entry leaves the earlier ones subscribed
    await sns.subscribe(
      {
        input: {
          TopicArn: topic.arn.value,
          Protocol: protocol,
          Endpoint: endpoint,
        },
      },
      options,
    );
  }
}
