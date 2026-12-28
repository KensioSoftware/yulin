import {
  CreateFunctionCommand,
  InvokeWithResponseStreamCommand,
  LambdaClient,
} from "@aws-sdk/client-lambda";
import { PutUserPolicyCommand } from "@aws-sdk/client-iam";
import { assertIdentical, assertStringIncludes } from "@kensio/smartass";
import { describe, it } from "vitest";

import { createSigner } from "../../../../../test/sigv4/sim-signer.js";
import { SimAwsLocalServer } from "../../../../serve/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaCodeZip } from "../../function/code/make-lambda-code-zip.js";

describe("Streaming an invocation over an endpoint URL", () => {
  it("streams chunks, then the handler's error, to an SDK client", async () => {
    // Given a served simulation with a streaming function that fails.
    const simAws = new SimAws();
    const srv = new SimAwsLocalServer({ simAws });
    await srv.listen();
    const credentials = await createSigner(simAws.iam(), "Invoker");
    await simAws.iam().putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "Invoker",
        PolicyName: "Invoke",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Action: "lambda:InvokeFunction",
            Resource: "*",
          },
        }),
      }),
    );
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: "streamer",
        Role: `arn:aws:iam::${simAws.defaultAccountId}:role/StreamerRole`,
        Handler: "index.handler",
        Code: {
          ZipFile: makeLambdaCodeZip(`
            exports.handler = awslambda.streamifyResponse(
              async (event, stream) => {
                stream.write("one ");
                stream.write("two");
                throw new Error("three");
              },
            );
          `),
        },
      }),
    );
    await simAws.backgroundTasksComplete();

    // When a client outside the simulation reads its response stream.
    const client = new LambdaClient({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${srv.port}`,
      credentials,
    });
    const { EventStream = [], ExecutedVersion } = await client.send(
      new InvokeWithResponseStreamCommand({ FunctionName: "streamer" }),
    );
    let text = "";
    let errorDetails: string | undefined;
    for await (const event of EventStream) {
      text += new TextDecoder().decode(event.PayloadChunk?.Payload);
      errorDetails ??= event.InvokeComplete?.ErrorDetails;
    }
    client.destroy();
    await srv.close();

    // Then it reads the chunks, and then the error that ended them.
    assertIdentical(ExecutedVersion, "$LATEST");
    assertIdentical(text, "one two");
    assertStringIncludes(errorDetails, "three");
  });
});
