/**
 * Read a streaming handler's response as it is written.
 */

import {
  CreateFunctionCommand,
  InvokeWithResponseStreamCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "assistant",
    Role: "arn:aws:iam::111111111111:role/AssistantRole",
    Handler: "index.handler",
    Code: {
      ZipFile: makeLambdaCodeZip(`
        exports.handler = awslambda.streamifyResponse(
          async (event, responseStream) => {
            responseStream.write("Your order ");
            responseStream.write("has shipped.");
            responseStream.end();
          },
        );
      `),
    },
  }),
);
await simAws.backgroundTasksComplete();

const { EventStream = [] } = await lambda.invokeWithResponseStream(
  new InvokeWithResponseStreamCommand({ FunctionName: "assistant" }),
);

for await (const event of EventStream) {
  if (event.PayloadChunk !== undefined) {
    // "Your order ", then "has shipped."
    console.log(new TextDecoder().decode(event.PayloadChunk.Payload));
  }

  if (event.InvokeComplete?.ErrorCode !== undefined) {
    console.error(event.InvokeComplete.ErrorDetails);
  }
}
