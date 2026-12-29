import {
  CreateAliasCommand,
  CreateFunctionCommand,
  InvokeWithResponseStreamCommand,
  PutFunctionConcurrencyCommand,
} from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import type { Writable } from "node:stream";
import { setImmediate } from "node:timers/promises";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../../test/lambda/created-function.factory.js";
import { twoVersionFunctionFactory } from "../../../../../../test/lambda/two-version-function.factory.js";
import { SimAws } from "../../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../../function/code/lambda-zip-file-input.js";
import { makeLambdaCodeZip } from "../../../function/code/make-lambda-code-zip.js";
import { simLambdaAwsLambdaGlobal } from "../../../function/stream/sim-lambda-awslambda-global.js";
import type {
  SimInvokeWithResponseStreamCommandOutput,
  SimInvokeWithResponseStreamEvent,
} from "./invoke-with-response-stream.command.js";

describe("InvokeWithResponseStream", () => {
  /** A simulation on a stopped clock, with one function running the code. */
  async function simAwsRunning(code: string) {
    const simAws = new SimAws();
    simAws.clock().freeze();
    const functionName = `answers-${faker.string.alphanumeric(8)}`;
    await simAws.lambda().createFunction(
      new CreateFunctionCommand({
        FunctionName: functionName,
        Role: `arn:aws:iam::${simAws.defaultAccountId}:role/AnswersRole`,
        Handler: "index.handler",
        Code: { ZipFile: makeLambdaCodeZip(code) },
      }),
    );
    await simAws.backgroundTasksComplete();

    return { simAws, functionName };
  }

  async function eventsOf({
    EventStream,
  }: SimInvokeWithResponseStreamCommandOutput): Promise<
    SimInvokeWithResponseStreamEvent[]
  > {
    assertNonNullable(EventStream);
    const events: SimInvokeWithResponseStreamEvent[] =
      await Array.fromAsync(EventStream);

    return events;
  }

  function textOf(event: SimInvokeWithResponseStreamEvent | undefined): string {
    return new TextDecoder().decode(event?.PayloadChunk?.Payload);
  }

  it("hands on each chunk before the handler has finished", async () => {
    // Given a streaming handler that waits a second between two chunks.
    const { simAws, functionName } = await simAwsRunning(`
      exports.handler = awslambda.streamifyResponse(async (event, stream) => {
        stream.setContentType("text/plain");
        stream.write("Hello, ");
        await new Promise((resolve) => setTimeout(resolve, 1000));
        stream.end(event.name);
      });
    `);
    const name = faker.person.firstName();
    const payload = JSON.stringify({ name });

    // When it is invoked, and the first chunk is read while it waits.
    const output = await simAws.lambda().invokeWithResponseStream(
      new InvokeWithResponseStreamCommand({
        FunctionName: functionName,
        Payload: Buffer.from(payload),
        LogType: "Tail",
      }),
    );
    assertNonNullable(output.EventStream);
    const reading = output.EventStream[Symbol.asyncIterator]();
    const next = async (): Promise<SimInvokeWithResponseStreamEvent> => {
      const { value } = await reading.next();

      return value as SimInvokeWithResponseStreamEvent;
    };
    const first = await next();
    await simAws.clock().advanceBy({ seconds: 1 });
    const second = await next();
    const last = await next();

    // Then both chunks arrived in turn, and the end carries the log tail.
    assertIdentical(output.StatusCode, 200);
    assertIdentical(output.ExecutedVersion, "$LATEST");
    assertIdentical(output.ResponseStreamContentType, "text/plain");
    assertIdentical(textOf(first), "Hello, ");
    assertIdentical(textOf(second), name);
    const { InvokeComplete: complete } = last;
    assertUndefined(complete?.ErrorCode);
    assertNonNullable(complete?.LogResult);
    assertStringIncludes(
      Buffer.from(complete.LogResult, "base64").toString(),
      "REPORT RequestId:",
    );
  });

  it("reports an error after the chunks written before it", async () => {
    // Given a streaming handler that fails part way through.
    const { simAws, functionName } = await simAwsRunning(`
      exports.handler = awslambda.streamifyResponse(async (event, stream) => {
        stream.write("partial");
        throw new RangeError("ran out");
      });
    `);

    // When it is invoked.
    const output = await simAws
      .lambda()
      .invokeWithResponseStream(
        new InvokeWithResponseStreamCommand({ FunctionName: functionName }),
      );
    const [chunk, end] = await eventsOf(output);

    // Then the call succeeded, and the stream ends by naming the error.
    assertIdentical(output.StatusCode, 200);
    assertIdentical(textOf(chunk), "partial");
    assertIdentical(end?.InvokeComplete?.ErrorCode, "Unhandled");
    assertStringIncludes(end.InvokeComplete.ErrorDetails, "ran out");
  });

  it("leaves out what a handler writes after it has timed out", async () => {
    // Given a streaming handler waiting on work its timeout cannot cancel.
    const simAws = new SimAws();
    simAws.clock().freeze();
    const work = Promise.withResolvers<undefined>();
    const wroteLate = Promise.withResolvers<undefined>();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Timeout: 3,
        Code: {
          ZipFile: makeLambdaZipFileInput(
            simLambdaAwsLambdaGlobal.streamifyResponse(
              async (_event: unknown, second: unknown) => {
                const stream = second as Writable;
                stream.write("in time");
                await work.promise;
                stream.write("too late");
                wroteLate.resolve(undefined);
              },
            ),
          ),
        },
      },
      { simAws },
    );

    // When it times out, and the work then finishes before anything is read.
    const output = await simAws
      .lambda()
      .invokeWithResponseStream(
        new InvokeWithResponseStreamCommand({ FunctionName }),
      );
    await simAws.clock().advanceBy({ seconds: 3 });
    await setImmediate();
    work.resolve(undefined);
    await wroteLate.promise;
    const [chunk, end] = await eventsOf(output);

    // Then only the chunk written in time comes before the timeout.
    assertIdentical(textOf(chunk), "in time");
    assertStringIncludes(end?.InvokeComplete?.ErrorDetails, "timed out");
  });

  it("answers any other handler's result as one chunk", async () => {
    // Given handlers that return a value, and that throw.
    const returning = await simAwsRunning(
      "exports.handler = async () => ({ ok: true });",
    );
    const throwing = await simAwsRunning(
      'exports.handler = async () => { throw new Error("no luck"); };',
    );

    // When each is invoked.
    const [returned, thrown] = await Promise.all(
      [returning, throwing].map(async ({ simAws, functionName }) =>
        eventsOf(
          await simAws.lambda().invokeWithResponseStream(
            new InvokeWithResponseStreamCommand({
              FunctionName: functionName,
            }),
          ),
        ),
      ),
    );

    // Then the value is one chunk, and the error leaves none.
    assertIdentical(textOf(returned?.[0]), '{"ok":true}');
    assertObjectEquals(returned?.[1], { InvokeComplete: {} });
    assertIdentical(thrown?.length, 1);
    assertStringIncludes(thrown[0]?.InvokeComplete?.ErrorDetails, "no luck");
  });

  it("checks a dry run without running the handler", async () => {
    // Given a function.
    const { simAws, functionName } = await simAwsRunning(
      'exports.handler = async () => { throw new Error("ran"); };',
    );

    // When a dry run is asked for.
    const output = await simAws.lambda().invokeWithResponseStream(
      new InvokeWithResponseStreamCommand({
        FunctionName: functionName,
        InvocationType: "DryRun",
      }),
    );

    // Then it answers 204 with no stream.
    assertIdentical(output.StatusCode, 204);
    assertUndefined(output.EventStream);
  });

  it("refuses an Event invocation, and one over the function's concurrency", async () => {
    // Given a function switched off by a reservation of zero.
    const { simAws, functionName } = await simAwsRunning(
      "exports.handler = async () => 1;",
    );
    await simAws.lambda().putFunctionConcurrency(
      new PutFunctionConcurrencyCommand({
        FunctionName: functionName,
        ReservedConcurrentExecutions: 0,
      }),
    );

    // When it is invoked asynchronously, and then synchronously.
    const event = await assertThrowsErrorAsync(async () =>
      simAws.lambda().invokeWithResponseStream({
        input: {
          FunctionName: functionName,
          InvocationType: "Event" as "DryRun",
        },
      }),
    );
    const throttled = await assertThrowsErrorAsync(async () =>
      simAws
        .lambda()
        .invokeWithResponseStream(
          new InvokeWithResponseStreamCommand({ FunctionName: functionName }),
        ),
    );

    // Then each is refused with the error real Lambda gives.
    assertIdentical(event.name, "InvalidParameterValueException");
    assertStringIncludes(event.message, "InvocationType Event");
    assertIdentical(throttled.name, "TooManyRequestsException");
  });

  it("streams from the version the alias weights choose", async () => {
    // Given an alias at version 1 sending all its traffic to version 2.
    const simAws = new SimAws();
    const { functionName } = await twoVersionFunctionFactory.make(
      {},
      { simAws },
    );
    await simAws.lambda().createAlias(
      new CreateAliasCommand({
        FunctionName: functionName,
        Name: "live",
        FunctionVersion: "1",
        RoutingConfig: { AdditionalVersionWeights: { "2": 1 } },
      }),
    );

    // When a response is streamed through the alias.
    const output = await simAws.lambda().invokeWithResponseStream(
      new InvokeWithResponseStreamCommand({
        FunctionName: functionName,
        Qualifier: "live",
      }),
    );
    const [chunk] = await eventsOf(output);

    // Then version 2 answered, and the output says so.
    assertIdentical(output.ExecutedVersion, "2");
    assertIdentical(textOf(chunk), JSON.stringify("2"));
  });
});
