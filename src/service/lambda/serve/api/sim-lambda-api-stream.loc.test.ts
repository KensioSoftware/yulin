import {
  InvokeWithResponseStreamCommand,
  type InvokeWithResponseStreamResponseEvent,
  LambdaClient,
} from "@aws-sdk/client-lambda";
import {
  assertArrayEquals,
  assertIdentical,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../test/lambda/created-function.factory.js";
import { servedUserCredentials } from "../../../../../test/serve/served-credentials.js";
import { serveSimAws } from "../../../../serve/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaCodeZip } from "../../function/code/make-lambda-code-zip.js";

describe("Streaming an invocation over an endpoint URL", () => {
  function textOf(event: InvokeWithResponseStreamResponseEvent): string {
    return new TextDecoder().decode(event.PayloadChunk?.Payload);
  }

  it("streams chunks, then the handler's error, to an SDK client", async () => {
    // Given a served simulation on a stopped clock, with a streaming function
    // that waits a second between two chunks and then fails.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const srv = await serveSimAws({ simAws });
    const credentials = await servedUserCredentials(simAws, "Invoker");
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Code: {
          ZipFile: makeLambdaCodeZip(`
            exports.handler = awslambda.streamifyResponse(
              async (event, stream) => {
                stream.write("one");
                await new Promise((resolve) => setTimeout(resolve, 1000));
                stream.write("two");
                throw new Error("three");
              },
            );
          `),
        },
      },
      { simAws },
    );

    // When a client outside the simulation reads its response stream, and time
    // passes only as each event arrives.
    const client = new LambdaClient({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${srv.port}`,
      credentials,
    });
    const { EventStream = [], ExecutedVersion } = await client.send(
      new InvokeWithResponseStreamCommand({ FunctionName }),
    );
    const events: InvokeWithResponseStreamResponseEvent[] = [];
    for await (const event of EventStream) {
      events.push(event);
      await simAws.clock().advanceBy({ seconds: 1 });
    }
    client.destroy();
    await srv.close();

    // Then each write is a chunk of its own, and the error that ended them is
    // the one last event.
    assertIdentical(ExecutedVersion, "$LATEST");
    assertArrayEquals(events.map(textOf), ["one", "two", ""]);
    assertStringIncludes(events[2]?.InvokeComplete?.ErrorDetails, "three");
  });
});
