/* oxlint-disable no-console -- printing is what these handlers are here to do. */
import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { InvokeCommand } from "@aws-sdk/client-lambda";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertObjectMatches,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { createdFunctionFactory } from "../../../../../../test/lambda/created-function.factory.js";
import { SimFixedClock } from "../../../../../util/clock/sim-clock.js";
import { SimAws } from "../../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../code/lambda-zip-file-input.js";
import { makeLambdaCodeZip } from "../../code/make-lambda-code-zip.js";

type LogRecord = Record<string, unknown>;

/** Every JSON line in a log group, oldest first. */
async function recordsIn(
  simAws: SimAws,
  logGroupName: string,
): Promise<readonly LogRecord[]> {
  const found = await simAws
    .logs()
    .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

  return (found.events ?? []).map(
    (event) => JSON.parse(event.message) as LogRecord,
  );
}

/** The records the handler made, without the Lambda service's own. */
function fromHandler(records: readonly LogRecord[]): readonly LogRecord[] {
  return records.filter((record) => record["type"] === undefined);
}

/** The records the Lambda service made. */
function fromPlatform(records: readonly LogRecord[]): readonly LogRecord[] {
  return records.filter((record) => record["type"] !== undefined);
}

describe("Lambda JSON log format", () => {
  it("records what an in-process handler prints as JSON objects", async () => {
    // Given a function logging JSON, whose handler prints text and an object.
    const now = faker.date.recent();
    const orderId = faker.string.uuid();
    const simAws = new SimAws({ clock: new SimFixedClock(now) });
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON" },
        Code: {
          ZipFile: makeLambdaZipFileInput((_event, context) => {
            console.log("handling", orderId);
            console.warn({ orderId, items: 0 });

            return context.awsRequestId;
          }),
        },
      },
      { simAws },
    );

    // When it is invoked.
    const invoked = await simAws
      .lambda()
      .invoke(new InvokeCommand({ FunctionName }));

    // Then each call is one record with a level, the simulated time and the
    // request it came from, and the object is kept as an object.
    assertNonNullable(invoked.Payload);
    const requestId = JSON.parse(
      Buffer.from(invoked.Payload).toString(),
    ) as string;
    const timestamp = now.toISOString();
    assertArrayEquals(
      fromHandler(await recordsIn(simAws, `/aws/lambda/${FunctionName}`)),
      [
        {
          timestamp,
          level: "INFO",
          requestId,
          message: `handling ${orderId}`,
        },
        {
          timestamp,
          level: "WARN",
          requestId,
          message: { orderId, items: 0 },
        },
      ],
    );
  });

  it("records what zip code prints the same way", async () => {
    // Given zip code logging at every level the console has, and at the
    // stream itself.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON", ApplicationLogLevel: "TRACE" },
        Code: {
          ZipFile: makeLambdaCodeZip(String.raw`exports.handler = async () => {
            console.trace("traced");
            console.debug("debugged");
            console.info("informed");
            console.error("failed", new TypeError("no items"));
            process.stdout.write('{"custom":true}\n');
          };`),
        },
      },
      { simAws },
    );

    // When it is invoked.
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // Then every line is recorded once, and a line written to the stream is
    // recorded as it was written.
    const records = fromHandler(
      await recordsIn(simAws, `/aws/lambda/${FunctionName}`),
    );
    assertArrayEquals(
      records.map((record) => record["level"]),
      ["TRACE", "DEBUG", "INFO", "ERROR", undefined],
    );
    assertObjectEquals(records.at(-1), { custom: true });

    // And the error among several arguments is described beside the message.
    const failed = records[3];
    assertIdentical(failed?.["errorType"], "TypeError");
    assertIdentical(failed["errorMessage"], "no items");
    assertStringIncludes(String(failed["message"]), "failed TypeError");
  });

  it("leaves out lines below the application log level", async () => {
    // Given a function recording warnings and worse, whose handler also
    // writes levelled JSON straight to the stream, as a logging library does.
    const simAws = new SimAws();
    const timestamp = faker.date.recent().toISOString();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON", ApplicationLogLevel: "WARN" },
        Code: {
          ZipFile: makeLambdaZipFileInput(() => {
            console.info("informed");
            console.error("failed");
            process.stdout.write(
              `${JSON.stringify({ timestamp, level: "info", message: "a" })}\n` +
                `${JSON.stringify({ timestamp, level: "error", message: "b" })}\n` +
                `${JSON.stringify({ level: "error", message: "untimed" })}\n` +
                "[1]\n{broken\n",
            );
          }),
        },
      },
      { simAws },
    );

    // When it is invoked.
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // Then only the lines Lambda reads an error level from are recorded. One
    // with no timestamp, and one that is no JSON object, count as INFO.
    assertArrayEquals(
      fromHandler(await recordsIn(simAws, `/aws/lambda/${FunctionName}`)).map(
        (record) => record["message"],
      ),
      ["failed", "b"],
    );
  });

  it("records the platform's own events at the system log level", async () => {
    // Given one function at the default level and another at DEBUG.
    const simAws = new SimAws();
    const standard = await createdFunctionFactory.make(
      { MemorySize: 256, LoggingConfig: { LogFormat: "JSON" } },
      { simAws },
    );
    const detailed = await createdFunctionFactory.make(
      { LoggingConfig: { LogFormat: "JSON", SystemLogLevel: "DEBUG" } },
      { simAws },
    );

    // When each is invoked.
    await Promise.all(
      [standard, detailed].map(
        async ({ FunctionName }) =>
          await simAws.lambda().invoke(new InvokeCommand({ FunctionName })),
      ),
    );

    // Then the report carries what the REPORT line would have.
    const records = await recordsIn(
      simAws,
      `/aws/lambda/${standard.FunctionName}`,
    );
    assertArrayEquals(
      records.map((record) => record["type"]),
      ["platform.start", "platform.report"],
    );
    assertObjectMatches(records[1]?.["record"] as LogRecord, {
      status: "success",
      metrics: { memorySizeMB: 256, maxMemoryUsedMB: 64, initDurationMs: 0 },
    });

    // And the runtime's own ending is only in the more detailed log.
    const detailedRecords = await recordsIn(
      simAws,
      `/aws/lambda/${detailed.FunctionName}`,
    );
    assertArrayEquals(
      detailedRecords.map((record) => record["type"]),
      ["platform.start", "platform.runtimeDone", "platform.report"],
    );
  });

  it("records an error nothing caught, and raises the report to WARN", async () => {
    // Given a function recording errors, and platform events at WARN alone.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: {
          LogFormat: "JSON",
          ApplicationLogLevel: "ERROR",
          SystemLogLevel: "WARN",
        },
        Code: {
          ZipFile: makeLambdaCodeZip(`
            class OrderError extends Error {}
            exports.handler = async () => {
              process.stdout.write("half a line");
              throw Object.assign(new OrderError("no items"), { code: "E1" });
            };`),
        },
      },
      { simAws },
    );

    // When it fails.
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // Then the error is a record a test can query by its members.
    const records = await recordsIn(simAws, `/aws/lambda/${FunctionName}`);
    const [failure] = fromHandler(records);
    assertObjectMatches(failure?.["message"] as LogRecord, {
      errorType: "OrderError",
      errorMessage: "no items",
      code: "E1",
    });

    // And the events of a failed invocation pass the WARN filter.
    assertArrayEquals(
      fromPlatform(records).map((record) => [
        record["type"],
        (record["record"] as LogRecord)["status"],
      ]),
      [
        ["platform.runtimeDone", "error"],
        ["platform.report", "error"],
      ],
    );
  });

  it("names a timeout by its AWS error type", async () => {
    // Given a function logging JSON that waits longer than it has.
    const simAws = new SimAws({ clock: new SimFixedClock(new Date()) });
    const { FunctionName } = await createdFunctionFactory.make(
      {
        Timeout: 1,
        LoggingConfig: { LogFormat: "JSON" },
        Code: {
          ZipFile: makeLambdaCodeZip(`exports.handler = async () =>
            await new Promise((resolve) => setTimeout(resolve, 5000));`),
        },
      },
      { simAws },
    );

    // When its time runs out.
    const invoking = simAws
      .lambda()
      .invoke(new InvokeCommand({ FunctionName }));
    await simAws.clock().advanceBy(2000);
    await invoking;

    // Then the log says what stopped it, and so does the report.
    const records = await recordsIn(simAws, `/aws/lambda/${FunctionName}`);
    const [failure] = fromHandler(records);
    assertObjectMatches(failure?.["message"] as LogRecord, {
      errorType: "Sandbox.Timedout",
    });
    const report = fromPlatform(records).at(-1)?.["record"] as LogRecord;
    assertIdentical(report["status"], "timeout");
  });

  it("formats a value JSON cannot hold", async () => {
    // Given a handler logging an object that refers to itself.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON" },
        Code: {
          ZipFile: makeLambdaZipFileInput(() => {
            const order: { self?: unknown } = {};
            order.self = order;
            console.log(order);
          }),
        },
      },
      { simAws },
    );

    // When it is invoked.
    await simAws.lambda().invoke(new InvokeCommand({ FunctionName }));

    // Then the record holds the text the console prints.
    const [record] = fromHandler(
      await recordsIn(simAws, `/aws/lambda/${FunctionName}`),
    );
    assertStringIncludes(String(record?.["message"]), "[Circular");
  });

  it("answers a log tail with the recorded lines", async () => {
    // Given a function leaving out debug lines.
    const simAws = new SimAws();
    const { FunctionName } = await createdFunctionFactory.make(
      {
        LoggingConfig: { LogFormat: "JSON" },
        Code: {
          ZipFile: makeLambdaZipFileInput(() => {
            console.debug("hidden");
            console.log("shown");
          }),
        },
      },
      { simAws },
    );

    // When an Invoke asks for the tail.
    const { LogResult } = await simAws
      .lambda()
      .invoke(new InvokeCommand({ FunctionName, LogType: "Tail" }));

    // Then it holds what the log group holds.
    assertNonNullable(LogResult);
    const tail = Buffer.from(LogResult, "base64").toString().trim();
    assertArrayLength(tail.split("\n"), 3);
    assertStringIncludes(tail, "shown");
  });
});
