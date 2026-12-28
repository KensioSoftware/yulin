import { simSdkEventStream } from "../../../../../sdk/index.js";
import type { SimLambdaFunction } from "../../../function/sim-lambda-function.js";
import { simLambdaInvokeRequestContext } from "../../../function/invoke/sim-lambda-invoke-request-context.js";
import { SimLambdaResponseFollower } from "../../../function/stream/sim-lambda-response-follower.js";
import type { SimLambdaResponseStream } from "../../../function/stream/sim-lambda-response-stream.js";
import { parseInvokeEvent } from "../invoke-payload.js";
import {
  simLambdaInvokeRequestOf,
  simLambdaLogResult,
} from "../invoke-request.js";
import {
  simLambdaStreamEnding,
  simLambdaStreamEvents,
} from "./invoke-stream-events.js";
import type {
  SimInvokeWithResponseStreamCommandInput,
  SimInvokeWithResponseStreamCommandOutput,
} from "./invoke-with-response-stream.command.js";

/**
 * Run an invocation and answer with its response as a stream of events.
 *
 * A streaming handler's response is answered as soon as it writes something,
 * with an event for each chunk. Any other handler's result is one chunk, once
 * it has finished. The stream closes with `InvokeComplete`, which is where a
 * handler's error is reported. A throttle is thrown, since nothing ran.
 */
export async function simLambdaStreamedResponse(
  simFunction: SimLambdaFunction,
  input: SimInvokeWithResponseStreamCommandInput,
  invokedFunctionArn: string,
): Promise<SimInvokeWithResponseStreamCommandOutput> {
  const event = parseInvokeEvent(input.Payload);
  const announced = Promise.withResolvers<
    SimLambdaResponseFollower | undefined
  >();
  const request = {
    ...simLambdaInvokeRequestOf(input, simFunction.logGroupName),
    onResponseStream: (stream: SimLambdaResponseStream): void => {
      announced.resolve(new SimLambdaResponseFollower(stream));
    },
  };

  const refusalsBefore = simFunction.concurrency.refusals;
  const invocation = simLambdaInvokeRequestContext.run(request, async () =>
    simFunction.invoke(event, invokedFunctionArn),
  );
  // Read straight after starting, as a buffered Invoke reads it. A refusal
  // counted before anything awaits is this invocation's.
  if (simFunction.concurrency.refusals > refusalsBefore) {
    await invocation;
  }

  const ending = simLambdaStreamEnding(invocation, async () => {
    announced.resolve(undefined);
    const follower = await announced.promise;
    follower?.end();
  });
  const follower = await announced.promise;
  await follower?.started();
  // A handler that streams nothing has its result, or its error.
  const { chunks } = follower ?? (await ending);

  return {
    $metadata: {},
    StatusCode: 200,
    ExecutedVersion: simFunction.version,
    ResponseStreamContentType:
      follower?.stream.contentType ?? "application/json",
    EventStream: simSdkEventStream(
      simLambdaStreamEvents(chunks, async () => {
        const { failure } = await ending;

        return { ...failure, ...simLambdaLogResult(request) };
      }),
    ),
  };
}
