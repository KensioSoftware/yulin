import { CreateFunctionUrlConfigCommand } from "@aws-sdk/client-lambda";
import { assertIdentical, assertNonNullable } from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../test/lambda/created-function.factory.js";
import { grantPublicFunctionUrl } from "../../../../test/lambda/public-url-fixture.js";
import { serveSimAws } from "../../../serve/index.js";
import { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaCodeZip } from "../function/code/make-lambda-code-zip.js";

describe("Streaming a Function URL response on localhost", () => {
  it("sends each chunk while the handler is still running", async () => {
    // Given a streaming Function URL on a stopped clock, whose handler waits a
    // second between two chunks.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Handler: "index.handler",
        Code: {
          ZipFile: makeLambdaCodeZip(`
            exports.handler = awslambda.streamifyResponse(
              async (event, stream) => {
                stream.write("one");
                await new Promise((resolve) => setTimeout(resolve, 1000));
                stream.end("two");
              },
            );
          `),
        },
      },
      { simAws },
    );
    assertNonNullable(FunctionName);
    const { FunctionUrl: functionUrl } = await simAws
      .lambda()
      .createFunctionUrlConfig(
        new CreateFunctionUrlConfigCommand({
          FunctionName,
          AuthType: "NONE",
          InvokeMode: "RESPONSE_STREAM",
        }),
      );
    assertNonNullable(functionUrl);
    await grantPublicFunctionUrl(simAws.lambda(), FunctionName);
    const srv = await serveSimAws({ simAws });

    try {
      // When a client reads it, and the second passes only once the first
      // chunk has arrived.
      const { body } = await fetch(srv.localUrl(functionUrl));
      assertNonNullable(body);
      const reading = body.pipeThrough(new TextDecoderStream()).getReader();
      const first = await reading.read();
      await simAws.clock().advanceBy({ seconds: 1 });
      const second = await reading.read();

      // Then each write arrived by itself.
      assertIdentical(first.value, "one");
      assertIdentical(second.value, "two");
    } finally {
      await srv.close();
    }
  });
});
