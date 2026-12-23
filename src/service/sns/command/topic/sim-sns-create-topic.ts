import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimSnsTopic } from "../../topic/sim-sns-topic.js";
import type { SimSnsTopicAttributes } from "../../topic/sim-sns-topic-attributes.js";
import { simSnsNewTopicAttributes } from "../../topic/sim-sns-topic-kind.js";
import { SimSnsTopicName } from "../../topic/sim-sns-topic-name.js";
import { SimSnsTopicTags } from "../../topic/sim-sns-topic-tags.js";
import type { SimSnsTopicStore } from "../../topic/sim-sns-topic-store.js";
import type { SimSnsRequestOptions } from "../sim-sns-request-options.js";
import type { SimSnsTopicAccess } from "./sim-sns-topic-access.js";
import {
  assertSimSnsSameTopicTags,
  simSnsAuthorizeCreateTopic,
} from "./sim-sns-create-topic-tags.js";
import { refuseUnsimulatedTopicInput } from "./sim-sns-unsimulated-topic-input.js";
import type {
  SimCreateTopicCommand,
  SimCreateTopicCommandOutput,
} from "./topic.command.js";

interface SimSnsCreateTopicProperties {
  readonly topics: SimSnsTopicStore;
  readonly access: SimSnsTopicAccess;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The CreateTopic command.
 *
 * Real SNS treats it as idempotent and leaves the existing topic alone: a
 * request for a name already taken answers with that topic's ARN without
 * applying the attributes it carries. That differs from SQS, which compares the
 * attributes and fails when they differ, and it is what makes a deployment
 * which creates its own topic safe to run twice. The one exception is tags. A
 * repeated request carrying tags the topic does not hold is refused, which is
 * how real SNS answers one.
 */
export class SimSnsCreateTopic {
  private readonly topics: SimSnsTopicStore;
  private readonly access: SimSnsTopicAccess;
  private readonly accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSnsCreateTopicProperties) {
    this.topics = properties.topics;
    this.access = properties.access;
    this.accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Create a topic, or answer with the existing one of that name.
   *
   * The attributes are read before the existing topic is looked for, so a
   * request naming one this simulation will not take is refused whether or not
   * the topic is already there. Reading them and then dropping them would leave
   * a repeated create quietly accepting an attribute the first one was refused
   * for.
   */
  handle(
    command: SimCreateTopicCommand,
    options?: SimSnsRequestOptions,
  ): SimCreateTopicCommandOutput {
    const input = command.input;

    refuseUnsimulatedTopicInput(input);

    const name = SimSnsTopicName.required(input.Name);
    const attributes = simSnsNewTopicAttributes(name, input.Attributes ?? {});
    const tags = SimSnsTopicTags.fromInput(input.Tags);

    simSnsAuthorizeCreateTopic(this.access, name.value, input.Tags, options);

    const existing = this.topics.find(name.value);

    if (existing !== undefined) {
      assertSimSnsSameTopicTags(existing, input.Tags, tags);
    }

    const topic = existing ?? this.created(name, attributes, tags);

    return { $metadata: {}, TopicArn: topic.arn.value };
  }

  /**
   * Create the topic itself, once the name is known to be free.
   */
  private created(
    name: SimSnsTopicName,
    attributes: SimSnsTopicAttributes,
    tags: SimSnsTopicTags,
  ): SimSnsTopic {
    const topic = new SimSnsTopic({
      name,
      accountRegionScope: this.accountRegionScope,
      attributes,
      tags,
    });

    this.topics.add(topic);

    return topic;
  }
}
