/**
 * Reading an error rate worked out from two metrics.
 */

import {
  GetMetricDataCommand,
  type MetricDataQuery,
  PutMetricDataCommand,
} from "@aws-sdk/client-cloudwatch";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const metrics = simAws.cloudWatch();

await metrics.putMetricData(
  new PutMetricDataCommand({
    Namespace: "Orders",
    MetricData: [
      {
        MetricName: "Failed",
        Value: 2,
        Timestamp: new Date("2026-08-16T09:00:10.000Z"),
      },
      {
        MetricName: "Placed",
        Value: 50,
        Timestamp: new Date("2026-08-16T09:00:20.000Z"),
      },
    ],
  }),
);

const sumOf = (Id: string, MetricName: string): MetricDataQuery => ({
  Id,
  MetricStat: {
    Metric: { Namespace: "Orders", MetricName },
    Period: 60,
    Stat: "Sum",
  },
  ReturnData: false,
});

const read = await metrics.getMetricData(
  new GetMetricDataCommand({
    MetricDataQueries: [
      { Id: "rate", Expression: "100 * failed / placed", Label: "Error rate" },
      sumOf("failed", "Failed"),
      sumOf("placed", "Placed"),
    ],
    StartTime: new Date("2026-08-16T09:00:00.000Z"),
    EndTime: new Date("2026-08-16T09:05:00.000Z"),
  }),
);

// [4]
console.log(read.MetricDataResults?.at(0)?.Values);
