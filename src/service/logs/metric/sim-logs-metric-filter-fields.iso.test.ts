import {
  type Dimension,
  GetMetricStatisticsCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  type MetricTransformation,
  PutLogEventsCommand,
  PutMetricFilterCommand,
  TestMetricFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";

describe("sim CloudWatch Logs metric filters reading the log event", () => {
  const metricNamespace = "Orders";
  const metricName = "Latency";

  /** A simulation where one metric filter saw the messages given. */
  async function published(
    filterPattern: string,
    transformation: Partial<MetricTransformation>,
    messages: readonly string[],
  ): Promise<SimAws> {
    const simAws = new SimAws();
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const logStreamName = faker.string.uuid();
    const logs = simAws.logs();

    await simAws.clock().setTo(new Date("2026-08-30T09:00:00.000Z"));
    await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));
    await logs.createLogStream(
      new CreateLogStreamCommand({ logGroupName, logStreamName }),
    );
    await logs.putMetricFilter(
      new PutMetricFilterCommand({
        logGroupName,
        filterName: "latency",
        filterPattern,
        metricTransformations: [
          { metricNamespace, metricName, metricValue: "1", ...transformation },
        ],
      }),
    );
    await logs.putLogEvents(
      new PutLogEventsCommand({
        logGroupName,
        logStreamName,
        logEvents: messages.map((message) => ({
          message,
          timestamp: simAws.clock().now().getTime(),
        })),
      }),
    );
    await simAws.backgroundTasksComplete();

    return simAws;
  }

  async function sum(
    simAws: SimAws,
    ...Dimensions: Dimension[]
  ): Promise<number | undefined> {
    const startedAt = simAws.clock().now().getTime();
    const { Datapoints } = await simAws.cloudWatch().getMetricStatistics(
      new GetMetricStatisticsCommand({
        Namespace: metricNamespace,
        MetricName: metricName,
        Dimensions,
        StartTime: new Date(startedAt),
        EndTime: new Date(startedAt + 60_000),
        Period: 60,
        Statistics: ["Sum"],
      }),
    );

    return Datapoints?.at(0)?.Sum;
  }

  it("publishes a number read out of a JSON log event", async () => {
    // Given two JSON lines carrying a latency, one of them as a string.
    // When a filter publishes the latency it matched.
    const simAws = await published(
      "{ $.latency = * }",
      { metricValue: "$.latency" },
      ['{"latency":120.5}', '{"latency":"30"}', '{"other":1}'],
    );

    // Then the metric holds both latencies.
    assertIdentical(await sum(simAws), 150.5);
    assertArrayEmpty(simAws.logs().metricPublicationFailures);
  });

  it("publishes a number and a dimension out of a space-delimited one", async () => {
    // Given a line whose fourth word is a size.
    // When a filter publishes the size under the server's name.
    const simAws = await published(
      "[ip, server, status = 4*, bytes]",
      { metricValue: "$bytes", dimensions: { Server: "$server" } },
      ["127.0.0.1 Prod 404 1534", "127.0.0.1 Prod 200 99"],
    );

    // Then the one that matched is counted under that server.
    assertIdentical(await sum(simAws, { Name: "Server", Value: "Prod" }), 1534);
  });

  it("leaves off a dimension the event has no value for", async () => {
    // Given an event with no `region`, one of the filter's two dimensions.
    // When the filter publishes it.
    const simAws = await published(
      "{ $.latency = * }",
      { dimensions: { Route: "$.route", Region: "$.region" } },
      ['{"latency":1,"route":"/orders"}'],
    );

    // Then the datapoint carries the one dimension that was found.
    assertIdentical(await sum(simAws, { Name: "Route", Value: "/orders" }), 1);
  });

  it("records a match it found no number in, and publishes nothing", async () => {
    // Given a filter whose matches do not always carry a number.
    // When one that carries a word and one that carries nothing are written.
    const simAws = await published(
      "{ $.level = ERROR }",
      { metricValue: "$.latency", defaultValue: 0 },
      ['{"level":"ERROR","latency":"slow"}', '{"level":"ERROR"}'],
    );

    // Then the metric has no datapoint, and the ledger says why.
    const failures = simAws.logs().metricPublicationFailures;

    assertUndefined(await sum(simAws));
    assertArrayLength(failures, 2);
    assertStringIncludes(failures[0].reason, "no number at $.latency");
  });

  it("tests a filter pattern against sample messages", async () => {
    // Given a simulation with no log group in it.
    const simAws = new SimAws();

    // When a pattern is tried against two messages.
    const { matches } = await simAws.logs().testMetricFilter(
      new TestMetricFilterCommand({
        filterPattern: "[..., status_code=5*, size]",
        logEventMessages: ["GET 200 10", "GET 503 20"],
      }),
    );

    // Then the one that matched is reported by its position in the request.
    assertObjectEquals(matches?.at(0) ?? {}, {
      eventNumber: 1,
      eventMessage: "GET 503 20",
      extractedValues: { $1: "GET", $status_code: "503", $size: "20" },
    });
    assertIdentical(matches?.length, 1);
  });

  it.for([
    ["no pattern", { filterPattern: undefined, logEventMessages: ["a"] }],
    ["no messages", { filterPattern: "", logEventMessages: undefined }],
    [
      "51 messages",
      {
        filterPattern: "",
        logEventMessages: Array.from({ length: 51 }, () => "a"),
      },
    ],
    ["an empty message", { filterPattern: "", logEventMessages: ["a", ""] }],
  ] as const)("refuses to test a filter given %s", async ([, input]) => {
    // When a request real CloudWatch Logs would not take is made.
    const error = await assertThrowsErrorAsync(
      async () => await new SimAws().logs().testMetricFilter({ input }),
    );

    // Then it is refused.
    assertInstanceOf(error, SimLogsInvalidParameterException);
  });

  it("authorizes testing a filter", async () => {
    // Given a caller with no permissions.
    const simAws = new SimAws();
    const arn = `arn:aws:iam::${simAws.defaultAccountId}:role/nobody`;

    // When it tries a pattern.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.logs().testMetricFilter(
          new TestMetricFilterCommand({
            filterPattern: "",
            logEventMessages: ["a"],
          }),
          { caller: { kind: "arn", arn } },
        ),
    );

    // Then IAM refuses it.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "logs:TestMetricFilter");
  });
});
