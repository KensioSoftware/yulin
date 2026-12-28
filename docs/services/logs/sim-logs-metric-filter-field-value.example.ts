/**
 * Publishing a latency out of a JSON log line, by route.
 */

import { GetMetricStatisticsCommand } from "@aws-sdk/client-cloudwatch";
import {
  CreateLogGroupCommand,
  CreateLogStreamCommand,
  PutLogEventsCommand,
  PutMetricFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";
const logStreamName = "web-1";
const startedAt = new Date("2026-08-30T09:00:00Z");

await simAws.clock().setTo(startedAt);
await simAws.logs().createLogGroup(new CreateLogGroupCommand({ logGroupName }));
await simAws
  .logs()
  .createLogStream(new CreateLogStreamCommand({ logGroupName, logStreamName }));

await simAws.logs().putMetricFilter(
  new PutMetricFilterCommand({
    logGroupName,
    filterName: "latency",
    filterPattern: "{ $.latency = * }",
    metricTransformations: [
      {
        metricNamespace: "Orders",
        metricName: "Latency",
        metricValue: "$.latency",
        dimensions: { Route: "$.route" },
      },
    ],
  }),
);

await simAws.logs().putLogEvents(
  new PutLogEventsCommand({
    logGroupName,
    logStreamName,
    logEvents: [
      {
        timestamp: startedAt.getTime(),
        message: JSON.stringify({ route: "/orders", latency: 120 }),
      },
    ],
  }),
);
await simAws.backgroundTasksComplete();

const statistics = new GetMetricStatisticsCommand({
  Namespace: "Orders",
  MetricName: "Latency",
  Dimensions: [{ Name: "Route", Value: "/orders" }],
  StartTime: startedAt,
  EndTime: new Date(startedAt.getTime() + 60_000),
  Period: 60,
  Statistics: ["Maximum"],
});
const measured = await simAws.cloudWatch().getMetricStatistics(statistics);

console.log(measured.Datapoints?.[0]?.Maximum); // 120
