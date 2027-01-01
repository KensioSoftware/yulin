import {
  DisableAlarmActionsCommand,
  ListTagsForResourceCommand,
  PutCompositeAlarmCommand,
  PutMetricAlarmCommand,
  type Tag,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-cloudwatch";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertFalse,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import { SimIamAccessDenied } from "../iam/error/sim-iam.error.js";
import { simIamPolicyDocumentFactory } from "../iam/policy/sim-iam-policy-document.factory.js";

async function putAlarm(
  simAws: SimAws,
  overrides: Partial<PutMetricAlarmCommand["input"]> = {},
  options?: Parameters<ReturnType<SimAws["cloudWatch"]>["putMetricAlarm"]>[1],
): Promise<void> {
  await simAws.cloudWatch().putMetricAlarm(
    new PutMetricAlarmCommand({
      AlarmName: "OrdersFailing",
      Namespace: "Orders",
      MetricName: "Failed",
      Statistic: "Sum",
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 5,
      ComparisonOperator: "GreaterThanThreshold",
      ...overrides,
    }),
    options,
  );
}

function arnOf(simAws: SimAws, alarmName: string): string {
  return `arn:aws:cloudwatch:${simAws.defaultRegionName}:${simAws.defaultAccountId}:alarm:${alarmName}`;
}

async function tagsOf(simAws: SimAws, alarmName: string): Promise<Tag[]> {
  const { Tags } = await simAws
    .cloudWatch()
    .listTagsForResource(
      new ListTagsForResourceCommand({ ResourceARN: arnOf(simAws, alarmName) }),
    );

  return (Tags ?? []).map(({ Key, Value }) => ({ Key, Value }));
}

/** Request options that make a call arrive as a role with one statement. */
async function asRole(
  simAws: SimAws,
  statement: object,
): Promise<{
  readonly caller: { readonly kind: "arn"; readonly arn: string };
}> {
  await simAws.iam().createRole(
    new CreateRoleCommand({
      RoleName: "Alarms",
      AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
        Statement: {
          Principal: { Service: "lambda.amazonaws.com" },
          Action: "sts:AssumeRole",
        },
      }),
    }),
  );
  await simAws.iam().putRolePolicy(
    new PutRolePolicyCommand({
      RoleName: "Alarms",
      PolicyName: "Alarms",
      PolicyDocument: simIamPolicyDocumentFactory.make({
        Statement: statement,
      }),
    }),
  );

  return {
    caller: {
      kind: "arn",
      arn: `arn:aws:iam::${simAws.defaultAccountId}:role/Alarms`,
    },
  };
}

describe("SimCloudWatch alarm tags", () => {
  it("creates an alarm with tags, and leaves them alone on an update", async () => {
    // Given an alarm created with a tag.
    const simAws = new SimAws();

    await putAlarm(simAws, { Tags: [{ Key: "team", Value: "orders" }] });

    // When it is put again with another tag.
    await putAlarm(simAws, { Tags: [{ Key: "team", Value: "billing" }] });

    // Then it has the tag it was created with, as on real CloudWatch.
    assertObjectEquals(await tagsOf(simAws, "OrdersFailing"), [
      { Key: "team", Value: "orders" },
    ]);
  });

  it("tags and untags a composite alarm", async () => {
    // Given a composite alarm with two tags.
    const simAws = new SimAws();
    const ResourceARN = arnOf(simAws, "Checkout");

    await simAws.cloudWatch().putCompositeAlarm(
      new PutCompositeAlarmCommand({
        AlarmName: "Checkout",
        AlarmRule: "FALSE",
        Tags: [{ Key: "team", Value: "orders" }],
      }),
    );

    // When one is replaced, one added, and the first removed.
    await simAws.cloudWatch().tagResource(
      new TagResourceCommand({
        ResourceARN,
        Tags: [
          { Key: "team", Value: "billing" },
          { Key: "stage", Value: "test" },
        ],
      }),
    );

    const tagged = await tagsOf(simAws, "Checkout");

    await simAws
      .cloudWatch()
      .untagResource(
        new UntagResourceCommand({ ResourceARN, TagKeys: ["team"] }),
      );

    // Then each request did what it says.
    assertObjectEquals(tagged, [
      { Key: "team", Value: "billing" },
      { Key: "stage", Value: "test" },
    ]);
    assertObjectEquals(await tagsOf(simAws, "Checkout"), [
      { Key: "stage", Value: "test" },
    ]);
  });

  it("refuses a resource that is not an alarm", async () => {
    // Given no alarms.
    const simAws = new SimAws();

    // When tags are asked for on a missing alarm, on something else, and on
    // nothing.
    const errors = await Promise.all(
      [arnOf(simAws, "Missing"), "arn:aws:sns:eu-west-2:1:t", undefined].map(
        async (ResourceARN) =>
          await assertThrowsErrorAsync(
            async () =>
              await simAws
                .cloudWatch()
                .listTagsForResource({ input: { ResourceARN } }),
          ),
      ),
    );

    // Then each is refused.
    assertObjectEquals(
      errors.map((error) => error.name),
      [
        "ResourceNotFoundException",
        "ResourceNotFoundException",
        "MissingRequiredParameterException",
      ],
    );
  });

  it("refuses a request without the tags or keys it is about", async () => {
    // Given an alarm.
    const simAws = new SimAws();

    await putAlarm(simAws);

    const input = { ResourceARN: arnOf(simAws, "OrdersFailing") };

    // When it is tagged with no Tags, and untagged with no TagKeys.
    const tagging = await assertThrowsErrorAsync(
      async () => await simAws.cloudWatch().tagResource({ input }),
    );
    const untagging = await assertThrowsErrorAsync(
      async () => await simAws.cloudWatch().untagResource({ input }),
    );

    // Then each is refused, naming what is missing.
    assertStringIncludes(tagging.message, "Tags must be present");
    assertStringIncludes(untagging.message, "TagKeys must be present");
  });

  it("allows a change by the tags an alarm holds", async () => {
    // Given a role that may switch off only the alarms of its team.
    const simAws = new SimAws();
    const role = await asRole(simAws, {
      Action: "cloudwatch:DisableAlarmActions",
      Resource: "*",
      Condition: { StringEquals: { "aws:ResourceTag/team": "orders" } },
    });

    await putAlarm(simAws, { Tags: [{ Key: "team", Value: "orders" }] });
    await putAlarm(simAws, { AlarmName: "Untagged" });

    // When it switches off each alarm.
    await simAws
      .cloudWatch()
      .disableAlarmActions(
        new DisableAlarmActionsCommand({ AlarmNames: ["OrdersFailing"] }),
        role,
      );

    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .cloudWatch()
          .disableAlarmActions(
            new DisableAlarmActionsCommand({ AlarmNames: ["Untagged"] }),
            role,
          ),
    );

    // Then only the tagged one is off.
    assertInstanceOf(error, SimIamAccessDenied);
    assertFalse(
      simAws.cloudWatch().findAlarm("OrdersFailing")?.definition.actionsEnabled,
    );
  });

  it("allows an alarm by the actions it is given", async () => {
    // Given a role that may only put alarms on one topic.
    const simAws = new SimAws();
    const topicArn = `arn:aws:sns:${simAws.defaultRegionName}:${simAws.defaultAccountId}:alerts`;
    const role = await asRole(simAws, {
      Action: "cloudwatch:PutMetricAlarm",
      Resource: "*",
      Condition: {
        "ForAllValues:StringEquals": { "cloudwatch:AlarmActions": [topicArn] },
      },
    });

    // When it puts one on that topic, and one on another.
    await putAlarm(simAws, { AlarmActions: [topicArn] }, role);

    const error = await assertThrowsErrorAsync(async () => {
      await putAlarm(
        simAws,
        { AlarmName: "Other", AlarmActions: [`${topicArn}-other`] },
        role,
      );
    });

    // Then only the first is there.
    assertInstanceOf(error, SimIamAccessDenied);
    assertArrayLength(simAws.cloudWatch().allAlarms(), 1);
  });

  it("creates a tagged composite alarm with leave to tag that alarm", async () => {
    // Given a role that may put any composite alarm and tag only one.
    const simAws = new SimAws();
    const role = await asRole(simAws, [
      {
        Effect: "Allow",
        Action: "cloudwatch:PutCompositeAlarm",
        Resource: "*",
      },
      {
        Effect: "Allow",
        Action: "cloudwatch:TagResource",
        Resource: arnOf(simAws, "Checkout"),
      },
    ]);
    const putComposite = async (AlarmName: string): Promise<void> => {
      await simAws.cloudWatch().putCompositeAlarm(
        new PutCompositeAlarmCommand({
          AlarmName,
          AlarmRule: "FALSE",
          Tags: [{ Key: "team", Value: "orders" }],
        }),
        role,
      );
    };

    // When it creates that alarm and another, each with a tag.
    await putComposite("Checkout");

    const error = await assertThrowsErrorAsync(async () => {
      await putComposite("Other");
    });

    // Then only the first is there.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "cloudwatch:TagResource");
    assertArrayLength(await tagsOf(simAws, "Checkout"), 1);
  });

  it("needs leave to tag an alarm it creates", async () => {
    // Given a role that may put alarms and not tag them.
    const simAws = new SimAws();
    const role = await asRole(simAws, {
      Action: "cloudwatch:PutMetricAlarm",
      Resource: "*",
    });

    // When it creates one with a tag.
    const error = await assertThrowsErrorAsync(async () => {
      await putAlarm(
        simAws,
        { Tags: [{ Key: "team", Value: "orders" }] },
        role,
      );
    });

    // Then it is denied for the tagging, and there is no alarm.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "cloudwatch:TagResource");
    assertArrayEmpty(simAws.cloudWatch().allAlarms());
  });
});
