import { simSdkWireEventMessage } from "../../../../sdk/wire/sim-sdk-wire-event-message.js";
import type { SimRestJsonOutput } from "../../../../serve/http/api/rest-json/sim-rest-json-route.type.js";
import type {
  SimInvokeWithResponseStreamCommandOutput,
  SimInvokeWithResponseStreamEvent,
} from "../../command/invoke/stream/invoke-with-response-stream.command.js";

/**
 * Write the response an InvokeWithResponseStream answers with.
 *
 * The body is an AWS event stream, sent as the handler writes it. A chunk
 * travels as its own bytes, and the closing `InvokeComplete` as JSON.
 */
export function simLambdaInvokeStreamResponse(
  output: SimRestJsonOutput,
): Response {
  const {
    StatusCode,
    EventStream,
    ExecutedVersion = "$LATEST",
    ResponseStreamContentType = "application/octet-stream",
  } = output as unknown as SimInvokeWithResponseStreamCommandOutput;

  if (EventStream === undefined) {
    return new Response(null, { status: StatusCode });
  }

  return new Response(ReadableStream.from(messages(EventStream)), {
    status: StatusCode,
    headers: {
      "content-type": ResponseStreamContentType,
      "x-amz-executed-version": ExecutedVersion,
    },
  });
}

async function* messages(
  events: AsyncIterable<SimInvokeWithResponseStreamEvent>,
): AsyncGenerator<Uint8Array> {
  for await (const { PayloadChunk, InvokeComplete } of events) {
    yield PayloadChunk === undefined
      ? simSdkWireEventMessage(
          "InvokeComplete",
          Buffer.from(JSON.stringify(InvokeComplete)),
        )
      : simSdkWireEventMessage(
          "PayloadChunk",
          PayloadChunk.Payload,
          "application/octet-stream",
        );
  }
}
