import { simSdkWireEventMessage } from "./sim-sdk-wire-event-message.js";
import { simSdkWireJsonBody } from "./sim-sdk-wire-json.js";

/**
 * The media type of an AWS event stream response body.
 */
export const simSdkWireEventStreamContentType =
  "application/vnd.amazon.eventstream";

/**
 * Encode an event stream as the `application/vnd.amazon.eventstream` body an
 * SDK reads it from.
 *
 * Each event is a union with one member set, as an SDK hands it to calling
 * code (`{ chunk: { bytes } }` or `{ contentBlockDelta: { ... } }`). The
 * member name is the message's event type, and its value is the JSON payload.
 *
 * The whole stream is read before the body is built. A simulated stream has
 * every event available at once, so sending them together loses nothing.
 */
export async function simSdkWireEventStreamBody(
  events: AsyncIterable<object>,
): Promise<Uint8Array> {
  const messages: Uint8Array[] = [];

  for await (const event of events) {
    const members = Object.entries(event).filter(
      ([, value]) => value !== undefined,
    );
    for (const [eventType, value] of members) {
      messages.push(
        simSdkWireEventMessage(eventType, simSdkWireJsonBody(value)),
      );
    }
  }

  return Buffer.concat(messages);
}
