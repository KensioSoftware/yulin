import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSnsTopicAttributeInput } from "../../topic/sim-sns-topic-attributes.js";
import { simCfnSnsAttributeValue } from "../sim-cfn-sns-attribute-value.js";
import { simCfnSnsResourceError } from "../sim-cfn-sns-resource-error.js";
import { snsTopicResourceType } from "../sim-cfn-sns-resource-types.js";
import {
  simCfnSnsInlineSubscriptions,
  type SimCfnSnsInlineSubscription,
} from "./sim-cfn-sns-inline-subscriptions.js";
import { SimCfnSnsTopicName } from "./sim-cfn-sns-topic-name.js";
import {
  attributePropertyNames,
  topicNamePropertyName,
  topicSubscriptionPropertyName,
  templateOnlyPropertyNames,
  unsimulatedPropertyReasons,
} from "./sim-cfn-sns-topic-property-names.js";

interface SimCfnSnsTopicPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::SNS::Topic CloudFormation properties into the shape CreateTopic
 * takes.
 *
 * A property naming a simulated topic attribute is passed straight through for
 * simulated SNS to validate. A real property simulated SNS does not model is
 * recorded against the Resource, and the topic is created without it.
 */
export class SimCfnSnsTopicProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: ReadonlyMap<string, SimCfnTemplateValue>;

  constructor(properties: SimCfnSnsTopicPropertiesProperties) {
    this.resource = properties.resource;
    this.properties = new Map(Object.entries(properties.properties));
  }

  /**
   * The topic name.
   *
   * An unnamed topic is named after the stack and the logical ID, as real
   * CloudFormation names one.
   */
  name(): string {
    const name = this.properties.get(topicNamePropertyName);

    if (name === undefined) {
      const { FifoTopic: fifoTopic } = this.attributes();

      return new SimCfnSnsTopicName({
        stackName: this.resource.stackName,
        logicalId: this.resource.logicalId,
        fifo: fifoTopic === "true",
      }).value;
    }

    if (typeof name !== "string") {
      throw this.propertyError(`${topicNamePropertyName} must be a string`);
    }

    return name;
  }

  /**
   * The topic attributes the template sets, in the string form CreateTopic
   * takes them in.
   */
  attributes(): SimSnsTopicAttributeInput {
    return Object.fromEntries(
      this.properties
        .entries()
        .filter(([name]) => this.isAttributeProperty(name))
        .map(([name, value]) => [name, simCfnSnsAttributeValue(value)]),
    );
  }

  /**
   * The subscriptions the topic declares inside itself.
   */
  inlineSubscriptions(): readonly SimCfnSnsInlineSubscription[] {
    return simCfnSnsInlineSubscriptions(
      this.resource.logicalId,
      this.properties.get(topicSubscriptionPropertyName),
    );
  }

  /**
   * Whether a property is handed to CreateTopic as an attribute.
   *
   * The three properties the CloudFormation layer reads itself are not, and
   * neither is one simulated SNS does not model, which is recorded as it is
   * reached. Anything else is refused as a property AWS::SNS::Topic does not
   * have, as real CloudFormation refuses it.
   */
  private isAttributeProperty(name: string): boolean {
    if (templateOnlyPropertyNames.has(name)) {
      return false;
    }

    if (attributePropertyNames.has(name)) {
      return true;
    }

    const unsimulatedReason = unsimulatedPropertyReasons.get(name);

    if (unsimulatedReason !== undefined) {
      this.resource.ignoreProperty(
        name,
        `${name} is a real ${snsTopicResourceType} property simulated SNS ` +
          `does not act on: ${unsimulatedReason}`,
      );

      return false;
    }

    throw this.propertyError(
      `${name} is not a property of ${snsTopicResourceType}`,
    );
  }

  private propertyError(reason: string): Error {
    return simCfnSnsResourceError(
      snsTopicResourceType,
      this.resource.logicalId,
      reason,
    );
  }
}
