import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";

/**
 * Whether a topic orders and deduplicates what is published to it. It is read
 * when the topic is created and never changes afterwards.
 */
export const simSnsFifoTopicAttributeName = "FifoTopic";

/**
 * Whether a message published without a deduplication id is given the SHA-256
 * of its body as one.
 */
export const simSnsContentBasedDeduplicationAttributeName =
  "ContentBasedDeduplication";

/**
 * Whether a deduplication id is unique within the topic or within one message
 * group of it.
 */
export const simSnsFifoThroughputScopeAttributeName = "FifoThroughputScope";

const throughputScopes = ["Topic", "MessageGroup"] as const;

type SimSnsFifoThroughputScope = (typeof throughputScopes)[number];

interface SimSnsFifoTopicAttributesProperties {
  readonly contentBasedDeduplication: boolean;
  readonly throughputScope: SimSnsFifoThroughputScope;
}

/**
 * Read a topic attribute that is either `true` or `false`.
 *
 * Case is ignored, because the Python example in the AWS documentation sends
 * `True` and `False`.
 */
export function simSnsBooleanTopicAttribute(
  name: string,
  value: string,
): boolean {
  const read = value.toLowerCase();

  if (read !== "true" && read !== "false") {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: AttributeValue: ${name} must be true or false, and ` +
        `this one is ${value}`,
    );
  }

  return read === "true";
}

function throughputScopeOf(value: string): SimSnsFifoThroughputScope {
  const scope = throughputScopes.find((known) => known === value);

  if (scope === undefined) {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: AttributeValue: ` +
        `${simSnsFifoThroughputScopeAttributeName} must be Topic or ` +
        `MessageGroup, and this one is ${value}`,
    );
  }

  return scope;
}

/**
 * The attributes only a FIFO topic has.
 */
export class SimSnsFifoTopicAttributes {
  public readonly contentBasedDeduplication: boolean;
  public readonly throughputScope: SimSnsFifoThroughputScope;

  private constructor(properties: SimSnsFifoTopicAttributesProperties) {
    this.contentBasedDeduplication = properties.contentBasedDeduplication;
    this.throughputScope = properties.throughputScope;
  }

  /**
   * What a FIFO topic has before a request sets anything.
   */
  static defaults(): SimSnsFifoTopicAttributes {
    return new this({
      contentBasedDeduplication: false,
      throughputScope: "Topic",
    });
  }

  /**
   * These attributes with a request's changes applied.
   */
  with(requested: ReadonlyMap<string, string>): SimSnsFifoTopicAttributes {
    const contentBased = requested.get(
      simSnsContentBasedDeduplicationAttributeName,
    );
    const scope = requested.get(simSnsFifoThroughputScopeAttributeName);

    return new SimSnsFifoTopicAttributes({
      contentBasedDeduplication:
        contentBased === undefined
          ? this.contentBasedDeduplication
          : simSnsBooleanTopicAttribute(
              simSnsContentBasedDeduplicationAttributeName,
              contentBased,
            ),
      throughputScope:
        scope === undefined ? this.throughputScope : throughputScopeOf(scope),
    });
  }

  /**
   * Add these attributes to what SNS reports about the topic.
   */
  reportInto(reported: Map<string, string>): void {
    reported.set(simSnsFifoTopicAttributeName, "true");
    reported.set(
      simSnsContentBasedDeduplicationAttributeName,
      String(this.contentBasedDeduplication),
    );
    reported.set(simSnsFifoThroughputScopeAttributeName, this.throughputScope);
  }
}

/**
 * Refuse the FIFO attributes on a standard topic.
 *
 * `ContentBasedDeduplication` set to `false` asks for what a standard topic
 * already does, so it is taken.
 */
export function assertSimSnsStandardTopicAttributes(
  requested: ReadonlyMap<string, string>,
): void {
  const contentBased = requested.get(
    simSnsContentBasedDeduplicationAttributeName,
  );

  if (
    contentBased !== undefined &&
    simSnsBooleanTopicAttribute(
      simSnsContentBasedDeduplicationAttributeName,
      contentBased,
    )
  ) {
    throw new SimSnsInvalidParameterException(
      "Invalid parameter: Attributes Reason: Content-based deduplication can " +
        "only be set for FIFO topics",
    );
  }

  if (requested.has(simSnsFifoThroughputScopeAttributeName)) {
    throw new SimSnsInvalidParameterException(
      `Invalid parameter: Attributes Reason: ` +
        `${simSnsFifoThroughputScopeAttributeName} can only be set for FIFO ` +
        `topics`,
    );
  }
}
