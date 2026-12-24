import { randomUUID } from "node:crypto";
import type { SimSnsMessageAttributes } from "./sim-sns-message-attributes.js";
import { SimSnsMessageBody } from "./sim-sns-message-body.js";
import type { SimSnsMessageOrdering } from "./sim-sns-message-ordering.js";
import type { SimSnsMessageStructure } from "./sim-sns-message-structure.js";
import { SimSnsMessageSubject } from "./sim-sns-message-subject.js";

/**
 * One message as a publisher describes it, with the request's own wrapping
 * removed.
 */
export interface SimSnsPublishedMessageInput {
  readonly message: string | undefined;
  readonly subject: string | undefined;
  readonly attributes: SimSnsMessageAttributes;
  readonly structure?: SimSnsMessageStructure | undefined;
  readonly ordering?: SimSnsMessageOrdering | undefined;
}

interface SimSnsPublishedMessageProperties {
  readonly messageId: string;
  readonly body: SimSnsMessageBody;
  readonly subject: SimSnsMessageSubject | undefined;
  readonly attributes: SimSnsMessageAttributes;
  readonly publishedAt: Date;
  readonly structure: SimSnsMessageStructure | undefined;
  readonly ordering: SimSnsMessageOrdering;
}

/**
 * One message a publish put on a topic.
 *
 * A topic keeps no messages, so nothing holds this after the publish that made
 * it. It exists so that everything a message has to be checked for happens in
 * one place, whether the publish was one of its own or one entry of a batch.
 * The size limit is the one thing left to the caller, because a batch is held
 * to it over the whole batch rather than over each entry.
 */
export class SimSnsPublishedMessage {
  public readonly messageId: string;
  public readonly body: SimSnsMessageBody;
  public readonly subject: SimSnsMessageSubject | undefined;
  public readonly attributes: SimSnsMessageAttributes;
  public readonly publishedAt: Date;
  public readonly ordering: SimSnsMessageOrdering;
  public readonly structure: SimSnsMessageStructure | undefined;

  private readonly properties: SimSnsPublishedMessageProperties;

  private constructor(properties: SimSnsPublishedMessageProperties) {
    this.properties = properties;
    this.messageId = properties.messageId;
    this.body = properties.body;
    this.subject = properties.subject;
    this.attributes = properties.attributes;
    this.publishedAt = properties.publishedAt;
    this.ordering = properties.ordering;
    this.structure = properties.structure;
  }

  /**
   * Read the message a publish describes, refusing one real SNS would refuse.
   */
  static of(
    input: SimSnsPublishedMessageInput,
    publishedAt: Date,
  ): SimSnsPublishedMessage {
    return new this({
      messageId: randomUUID(),
      body: SimSnsMessageBody.of(input.message),
      subject: SimSnsMessageSubject.optional(input.subject),
      attributes: input.attributes,
      publishedAt,
      structure: input.structure,
      ordering: input.ordering ?? {},
    });
  }

  /**
   * This message as a FIFO topic numbered it.
   */
  withSequenceNumber(sequenceNumber: string): SimSnsPublishedMessage {
    return new SimSnsPublishedMessage({
      ...this.properties,
      ordering: { ...this.ordering, sequenceNumber },
    });
  }

  /**
   * This message as an endpoint of a protocol receives it, with the body its
   * `MessageStructure` has for the protocol.
   */
  forProtocol(protocol: string): SimSnsPublishedMessage {
    if (this.structure === undefined) {
      return this;
    }

    return new SimSnsPublishedMessage({
      ...this.properties,
      body: SimSnsMessageBody.chosen(this.structure.bodyFor(protocol)),
    });
  }

  /**
   * What this message weighs against the publish size limit.
   */
  get byteSize(): number {
    return this.body.byteSize + this.attributes.byteSize;
  }
}
