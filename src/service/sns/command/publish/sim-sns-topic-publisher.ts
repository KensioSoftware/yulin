import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimSnsFanOut } from "../../delivery/sim-sns-fan-out.js";
import { SimSnsPublishedMessage } from "../../message/sim-sns-published-message.js";
import type { SimSnsTopic } from "../../topic/sim-sns-topic.js";
import type {
  SimSnsPublishBatchResultEntry,
  SimSnsPublishedFields,
} from "./publish.command.js";
import { simSnsPublishedMessageInput } from "./sim-sns-publish-input.js";

interface SimSnsTopicPublisherProperties {
  readonly clock: BackgroundScheduler;
  readonly fanOut: SimSnsFanOut;
}

/**
 * Reads the messages a request publishes to a topic, and puts them on it.
 */
export class SimSnsTopicPublisher {
  private readonly clock: BackgroundScheduler;
  private readonly fanOut: SimSnsFanOut;

  constructor(properties: SimSnsTopicPublisherProperties) {
    this.clock = properties.clock;
    this.fanOut = properties.fanOut;
  }

  /**
   * Put a message on its topic, and answer with what the publish reports.
   *
   * A FIFO topic accepts a duplicate without delivering it.
   */
  accept(
    topic: SimSnsTopic,
    published: SimSnsPublishedMessage,
  ): Pick<SimSnsPublishBatchResultEntry, "MessageId" | "SequenceNumber"> {
    const { messageId, sequenceNumber, message } = topic.accept(
      published,
      this.clock.now(),
    );

    if (message !== undefined) {
      this.fanOut.publish(topic, message);
    }

    return {
      MessageId: messageId,
      ...(sequenceNumber !== undefined && { SequenceNumber: sequenceNumber }),
    };
  }

  /**
   * Read and check one message a request describes.
   */
  read(
    topic: SimSnsTopic,
    published: SimSnsPublishedFields,
  ): SimSnsPublishedMessage {
    return SimSnsPublishedMessage.of(
      simSnsPublishedMessageInput(published, topic.attributes.fifo),
      this.clock.now(),
    );
  }
}
