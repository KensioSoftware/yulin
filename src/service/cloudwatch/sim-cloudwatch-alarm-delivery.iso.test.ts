import {
  DescribeAlarmsCommand,
  DisableAlarmActionsCommand,
  EnableAlarmActionsCommand,
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";
import {
  PutPermissionCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import { AddPermissionCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../lambda/index.js";

const startedAt = new Date("2026-08-16T09:00:00.000Z");
const alarmsPrincipal = "lambda.alarms.cloudwatch.amazonaws.com";

/** The parts these tests read of what a function is invoked with. */
interface AlarmEvent {
  readonly source: string;
  readonly alarmArn?: string;
  readonly "detail-type"?: string;
  readonly resources?: readonly string[];
  readonly alarmData?: AlarmData;
  readonly detail?: AlarmData;
}

interface AlarmData {
  readonly alarmName: string;
  readonly state: { readonly value: string; readonly reasonData?: string };
  readonly previousState: { readonly value: string };
  readonly configuration: object;
}

/**
 * A simulation with a function recording every event it is given, which the
 * principal named may invoke.
 */
async function withFunction(admitted: string): Promise<{
  readonly simAws: SimAws;
  readonly received: AlarmEvent[];
  readonly functionArn: string;
}> {
  const simAws = new SimAws();
  const received: AlarmEvent[] = [];

  await simAws.clock().setTo(startedAt);
  await simAws.lambda().createFunction({
    input: {
      FunctionName: "respond",
      Role: `arn:aws:iam::${simAws.defaultAccountId}:role/RespondRole`,
      Code: {
        ZipFile: makeLambdaZipFileInput((event: unknown) => {
          received.push(event as AlarmEvent);
        }),
      },
    },
  });
  await simAws.lambda().addPermission(
    new AddPermissionCommand({
      FunctionName: "respond",
      StatementId: "alarms",
      Action: "lambda:InvokeFunction",
      Principal: admitted,
      SourceAccount: simAws.defaultAccountId,
    }),
  );

  return {
    simAws,
    received,
    functionArn: `arn:aws:lambda:${simAws.defaultRegionName}:${simAws.defaultAccountId}:function:respond`,
  };
}

async function putAlarm(
  simAws: SimAws,
  overrides: Partial<PutMetricAlarmCommand["input"]> = {},
): Promise<void> {
  await simAws.cloudWatch().putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "OrdersFailing",
      Namespace: "Orders",
      MetricName: "Failed",
      Dimensions: [{ Name: "Channel", Value: "web" }],
      Statistic: "Sum",
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      ...overrides,
    }),
  );
}

async function force(
  simAws: SimAws,
  StateValue: "ALARM" | "OK",
): Promise<void> {
  await simAws.cloudWatch().setAlarmState(
    new SetAlarmStateCommand({
      AlarmName: "OrdersFailing",
      StateValue,
      StateReason: "Forced",
      StateReasonData: '{"drill":true}',
    }),
  );
  await simAws.backgroundTasksComplete();
}

/** Send every alarm state change on the default bus to the function. */
async function ruleFor(simAws: SimAws, functionArn: string): Promise<void> {
  await simAws.eventBridge().putRule(
    new PutRuleCommand({
      Name: "alarms",
      EventPattern: JSON.stringify({
        source: ["aws.cloudwatch"],
        "detail-type": ["CloudWatch Alarm State Change"],
      }),
    }),
  );
  await simAws.eventBridge().putTargets(
    new PutTargetsCommand({
      Rule: "alarms",
      Targets: [{ Id: "respond", Arn: functionArn }],
    }),
  );
}

describe("SimCloudWatch alarm delivery", () => {
  it("invokes a Lambda function with the alarm and both its states", async () => {
    // Given an alarm that invokes a function when it fires.
    const { simAws, received, functionArn } =
      await withFunction(alarmsPrincipal);

    await putAlarm(simAws, { AlarmActions: [functionArn] });

    // When it fires.
    await force(simAws, "ALARM");

    // Then the function gets the event AWS documents.
    const [event] = received;

    assertArrayLength(received, 1);
    assertNonNullable(event);
    assertIdentical(event.source, "aws.cloudwatch");
    assertStringIncludes(event.alarmArn ?? "", ":alarm:OrdersFailing");
    assertIdentical(event.alarmData?.alarmName, "OrdersFailing");
    assertIdentical(event.alarmData.state.value, "ALARM");
    assertIdentical(event.alarmData.state.reasonData, '{"drill":true}');
    assertIdentical(event.alarmData.previousState.value, "INSUFFICIENT_DATA");
    assertObjectEquals(event.alarmData.configuration, {
      metrics: [
        {
          id: "m1",
          metricStat: {
            metric: {
              namespace: "Orders",
              name: "Failed",
              dimensions: { Channel: "web" },
            },
            period: 60,
            stat: "Sum",
          },
          returnData: true,
        },
      ],
    });
  });

  it("records a function whose policy admits someone else", async () => {
    // Given a function only EventBridge may invoke.
    const { simAws, received, functionArn } = await withFunction(
      "events.amazonaws.com",
    );

    await putAlarm(simAws, { AlarmActions: [functionArn] });

    // When the alarm fires.
    await force(simAws, "ALARM");

    // Then the function is left alone, and the failure says what to grant.
    const failure = simAws.cloudWatch().alarmActionFailures.at(0);

    assertArrayEmpty(received);
    assertStringIncludes(failure?.reason ?? "", alarmsPrincipal);
    assertStringIncludes(failure?.reason ?? "", "AddPermission");
  });

  it("invokes a function in an account whose organization denies it", async () => {
    // Given an organization denying every principal leave to invoke.
    const { simAws, received, functionArn } =
      await withFunction(alarmsPrincipal);

    simAws.organizations().attachServiceControlPolicy(simAws.defaultAccountId, {
      Version: "2012-10-17",
      Statement: {
        Effect: "Deny",
        Action: "lambda:InvokeFunction",
        Resource: "*",
      },
    });
    await putAlarm(simAws, { AlarmActions: [functionArn] });

    // When the alarm fires.
    await force(simAws, "ALARM");

    // Then it is invoked, because the policy does not limit AWS services.
    assertArrayLength(received, 1);
  });

  it("records a function that is not there", async () => {
    // Given an alarm naming a function nobody created.
    const { simAws, functionArn } = await withFunction(alarmsPrincipal);

    await putAlarm(simAws, { AlarmActions: [`${functionArn}-missing`] });

    // When it fires.
    await force(simAws, "ALARM");

    // Then the failure names the function.
    assertStringIncludes(
      simAws.cloudWatch().alarmActionFailures.at(0)?.reason ?? "",
      "respond-missing",
    );
  });

  it("puts a state change event on the default bus", async () => {
    // Given a rule for alarm state changes, and an alarm with no actions.
    const { simAws, received, functionArn } = await withFunction(
      "events.amazonaws.com",
    );

    await ruleFor(simAws, functionArn);
    await putAlarm(simAws);

    // When the alarm fires.
    await force(simAws, "ALARM");

    // Then the rule's target gets the event.
    const [event] = received;

    assertArrayLength(received, 1);
    assertNonNullable(event);
    assertIdentical(event["detail-type"], "CloudWatch Alarm State Change");
    assertStringIncludes(event.resources?.at(0) ?? "", ":alarm:OrdersFailing");
    assertIdentical(event.detail?.state.value, "ALARM");
    assertIdentical(event.detail.previousState.value, "INSUFFICIENT_DATA");
  });

  it("puts an event on the bus while its actions are off", async () => {
    // Given a rule and an alarm that both reach one function, and the alarm's
    // actions turned off.
    const { simAws, received, functionArn } =
      await withFunction(alarmsPrincipal);

    await simAws.lambda().addPermission(
      new AddPermissionCommand({
        FunctionName: "respond",
        StatementId: "events",
        Action: "lambda:InvokeFunction",
        Principal: "events.amazonaws.com",
      }),
    );
    await ruleFor(simAws, functionArn);
    await putAlarm(simAws, { AlarmActions: [functionArn] });

    const AlarmNames = ["OrdersFailing", "Missing"];

    await simAws
      .cloudWatch()
      .disableAlarmActions(new DisableAlarmActionsCommand({ AlarmNames }));

    // When it fires, and then recovers and fires with its actions back on.
    await force(simAws, "ALARM");

    const whileOff = received.map((event) => event["detail-type"]);

    await simAws
      .cloudWatch()
      .enableAlarmActions(new EnableAlarmActionsCommand({ AlarmNames }));
    await force(simAws, "OK");
    await force(simAws, "ALARM");

    // Then every change made an event, and only the last carried out the
    // action.
    const described = await simAws
      .cloudWatch()
      .describeAlarms(new DescribeAlarmsCommand({}));

    assertArrayEquals(whileOff, ["CloudWatch Alarm State Change"]);
    assertArrayLength(
      received.filter((event) => event.detail !== undefined),
      3,
    );
    assertArrayLength(
      received.filter((event) => event.alarmData !== undefined),
      1,
    );
    assertTrue(described.MetricAlarms?.at(0)?.ActionsEnabled);
  });

  it("carries out its actions when the bus refuses the event", async () => {
    // Given a default bus that denies everyone, and an alarm on a function.
    const { simAws, received, functionArn } =
      await withFunction(alarmsPrincipal);
    const busArn = `arn:aws:events:${simAws.defaultRegionName}:${simAws.defaultAccountId}:event-bus/default`;

    await simAws.eventBridge().putPermission(
      new PutPermissionCommand({
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Sid: "DenyAll",
            Effect: "Deny",
            Principal: "*",
            Action: "events:PutEvents",
            Resource: busArn,
          },
        }),
      }),
    );
    await putAlarm(simAws, { AlarmActions: [functionArn] });

    // When the alarm fires.
    await force(simAws, "ALARM");

    // Then the function is invoked, and the lost event is recorded.
    assertArrayLength(received, 1);
    assertIdentical(
      simAws.cloudWatch().alarmActionFailures.at(0)?.actionArn,
      busArn,
    );
  });

  it("tells a subscriber about a child before its composite alarm", async () => {
    // Given a composite alarm invoking the same function as its child.
    const { simAws, received, functionArn } =
      await withFunction(alarmsPrincipal);

    await putAlarm(simAws, { AlarmActions: [functionArn] });
    await simAws.cloudWatch().putCompositeAlarm(
      new PutCompositeAlarmCommand({
        AlarmName: "Checkout",
        AlarmRule: "ALARM(OrdersFailing)",
        AlarmActions: [functionArn],
      }),
    );

    // When the child fires.
    await force(simAws, "ALARM");

    // Then both reach the function in the order they happened.
    assertArrayEquals(
      received.map((event) => event.alarmData?.alarmName),
      ["OrdersFailing", "Checkout"],
    );
    assertObjectEquals(received.at(1)?.alarmData?.configuration, {
      alarmRule: "ALARM(OrdersFailing)",
    });
  });
});
