import {
  CloudWatchClient,
  DeleteAlarmsCommand,
  DescribeAlarmHistoryCommand,
  DescribeAlarmsCommand,
  DisableAlarmActionsCommand,
  EnableAlarmActionsCommand,
  GetMetricDataCommand,
  GetMetricStatisticsCommand,
  ListMetricsCommand,
  ListTagsForResourceCommand,
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  PutMetricDataCommand,
  SetAlarmStateCommand,
  TagResourceCommand,
  UntagResourceCommand,
  type AlarmType,
} from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayIncludesAll,
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertObjectEquals,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../sdk/index.js";
import { SimAws } from "../../aws/sim-aws.js";

const publishedAt = new Date("2026-08-16T09:00:10.000Z");
const window = {
  StartTime: new Date("2026-08-16T09:00:00.000Z"),
  EndTime: new Date("2026-08-16T09:01:00.000Z"),
};

describe("SimCloudWatchSdkCommandRouter", () => {
  it("names every Command simulated CloudWatch handles", () => {
    // Given a scoped simulated CloudWatch.
    const simAws = new SimAws();

    // When its supported Command names are asked for.
    const names = simAws
      .cloudWatch()
      .sdkCommandRouter()
      .supportedCommandNames();

    // Then each simulated operation is routable by SDK Command name.
    assertArrayIncludesAll(names, [
      "PutMetricDataCommand",
      "ListMetricsCommand",
      "GetMetricStatisticsCommand",
      "GetMetricDataCommand",
      "PutMetricAlarmCommand",
      "DescribeAlarmsCommand",
      "DeleteAlarmsCommand",
      "SetAlarmStateCommand",
      "DescribeAlarmHistoryCommand",
      "PutCompositeAlarmCommand",
      "EnableAlarmActionsCommand",
      "DisableAlarmActionsCommand",
      "TagResourceCommand",
      "UntagResourceCommand",
      "ListTagsForResourceCommand",
    ]);
  });

  it("has no route for a Command it does not handle", () => {
    // Given a scoped simulated CloudWatch.
    const simAws = new SimAws();

    // When a CloudWatch Command outside what is simulated is looked up.
    const route = simAws
      .cloudWatch()
      .sdkCommandRouter()
      .route("PutDashboardCommand");

    // Then there is no route for it.
    assertUndefined(route);
  });
});

describe("CloudWatch SDK interception", () => {
  it("routes an intercepted CloudWatchClient to simulated CloudWatch", async () => {
    // Given an intercepted CloudWatch SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchClient);

    const client = new CloudWatchClient({ region: "eu-west-2" });

    // When ordinary SDK code publishes a metric and reads it back every way it
    // can.
    await client.send(
      new PutMetricDataCommand({
        Namespace: "Orders",
        MetricData: [
          { MetricName: "Failed", Value: 4, Timestamp: publishedAt },
        ],
      }),
    );

    const listed = await client.send(new ListMetricsCommand({}));
    const statistics = await client.send(
      new GetMetricStatisticsCommand({
        Namespace: "Orders",
        MetricName: "Failed",
        Statistics: ["Sum"],
        Period: 60,
        ...window,
      }),
    );
    const data = await client.send(
      new GetMetricDataCommand({
        MetricDataQueries: [
          {
            Id: "failed",
            MetricStat: {
              Metric: { Namespace: "Orders", MetricName: "Failed" },
              Period: 60,
              Stat: "Sum",
            },
          },
        ],
        ...window,
      }),
    );

    // Then every operation reached the simulator, with nothing touching the
    // network.
    assertArrayEquals(
      listed.Metrics?.map((metric) => metric.MetricName),
      ["Failed"],
    );
    assertIdentical(statistics.Datapoints?.at(0)?.Sum, 4);
    assertArrayEquals(data.MetricDataResults?.at(0)?.Values, [4]);
  });

  it("keeps one Region's metrics out of another's", async () => {
    // Given a metric published through a client in one Region.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchClient);

    await new CloudWatchClient({ region: "eu-west-2" }).send(
      new PutMetricDataCommand({
        Namespace: "Orders",
        MetricData: [{ MetricName: "Failed", Value: 1 }],
      }),
    );

    // When another Region's client lists its metrics.
    const listed = await new CloudWatchClient({ region: "us-east-1" }).send(
      new ListMetricsCommand({}),
    );

    // Then it sees none of them, as it would in an account.
    assertArrayEquals(listed.Metrics ?? [], []);
  });

  it("routes every alarm Command through the intercepted client", async () => {
    // Given an intercepted CloudWatch SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchClient);

    const client = new CloudWatchClient({ region: "eu-west-2" });

    // When ordinary SDK code creates an alarm and drives it through its whole
    // life.
    await client.send(
      new PutMetricAlarmCommand({
        AlarmName: "OrdersFailing",
        Namespace: "Orders",
        MetricName: "Failed",
        Statistic: "Sum",
        Period: 60,
        EvaluationPeriods: 1,
        Threshold: 5,
        ComparisonOperator: "GreaterThanThreshold",
      }),
    );
    await client.send(
      new SetAlarmStateCommand({
        AlarmName: "OrdersFailing",
        StateValue: "ALARM",
        StateReason: "Forced through the SDK",
      }),
    );

    const described = await client.send(new DescribeAlarmsCommand({}));
    const history = await client.send(
      new DescribeAlarmHistoryCommand({ AlarmName: "OrdersFailing" }),
    );

    await client.send(
      new DeleteAlarmsCommand({ AlarmNames: ["OrdersFailing"] }),
    );

    const afterDelete = await client.send(new DescribeAlarmsCommand({}));

    // Then every operation reached the simulator.
    assertIdentical(described.MetricAlarms?.at(0)?.StateValue, "ALARM");
    assertArrayLength(history.AlarmHistoryItems ?? [], 1);
    assertArrayEmpty(afterDelete.MetricAlarms ?? []);
  });

  it("routes composite alarms, action switches and tags", async () => {
    // Given an intercepted CloudWatch SDK client.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchClient);

    const client = new CloudWatchClient({ region: "eu-west-2" });

    // When SDK code creates a composite alarm, switches its actions off and
    // on, and changes its tags.
    await client.send(
      new PutCompositeAlarmCommand({
        AlarmName: "Checkout",
        AlarmRule: "TRUE",
      }),
    );

    const AlarmNames = ["Checkout"];
    const AlarmTypes: AlarmType[] = ["CompositeAlarm"];

    await client.send(new DisableAlarmActionsCommand({ AlarmNames }));

    const off = await client.send(new DescribeAlarmsCommand({ AlarmTypes }));

    await client.send(new EnableAlarmActionsCommand({ AlarmNames }));

    const on = await client.send(new DescribeAlarmsCommand({ AlarmTypes }));
    const ResourceARN = on.CompositeAlarms?.at(0)?.AlarmArn;

    await client.send(
      new TagResourceCommand({
        ResourceARN,
        Tags: [
          { Key: "team", Value: "orders" },
          { Key: "stage", Value: "test" },
        ],
      }),
    );
    await client.send(
      new UntagResourceCommand({ ResourceARN, TagKeys: ["stage"] }),
    );

    const { Tags } = await client.send(
      new ListTagsForResourceCommand({ ResourceARN }),
    );

    // Then every operation reached the simulator.
    assertFalse(off.CompositeAlarms?.at(0)?.ActionsEnabled);
    assertTrue(on.CompositeAlarms?.at(0)?.ActionsEnabled);
    assertObjectEquals(
      Tags?.map(({ Key, Value }) => ({ Key, Value })),
      [{ Key: "team", Value: "orders" }],
    );
  });
});
