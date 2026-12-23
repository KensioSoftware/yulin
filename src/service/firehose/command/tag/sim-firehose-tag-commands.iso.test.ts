import {
  CreateDeliveryStreamCommand,
  DescribeDeliveryStreamCommand,
  ListTagsForDeliveryStreamCommand,
  TagDeliveryStreamCommand,
  UntagDeliveryStreamCommand,
} from "@aws-sdk/client-firehose";
import {
  assertArrayEquals,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";

const DeliveryStreamName = "order-events";

describe("Firehose tags", () => {
  /**
   * Create a delivery stream carrying the tags given.
   */
  async function createTagged(
    simAws: SimAws,
    tags: Readonly<Record<string, string>>,
    caller?: SimAwsCaller,
  ): Promise<void> {
    await simAws.firehose().createDeliveryStream(
      new CreateDeliveryStreamCommand({
        DeliveryStreamName,
        ExtendedS3DestinationConfiguration: {
          BucketARN: "arn:aws:s3:::order-archive",
          RoleARN: `arn:aws:iam::${simAws.defaultAccountId}:root`,
        },
        Tags: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })),
      }),
      caller && { caller },
    );
  }

  /**
   * The tags the delivery stream holds, as `key=value` strings.
   */
  async function tagsOf(simAws: SimAws): Promise<string[]> {
    const { Tags } = await simAws
      .firehose()
      .listTagsForDeliveryStream(
        new ListTagsForDeliveryStreamCommand({ DeliveryStreamName }),
      );

    return Tags.map(({ Key, Value }) => `${Key}=${Value}`);
  }

  it("holds the tags it is created with, and changes them on request", async () => {
    // Given a delivery stream created with two tags
    const simAws = new SimAws();
    await createTagged(simAws, { team: "orders", stage: "test" });

    // When one is replaced, one added and one removed
    await simAws.firehose().tagDeliveryStream(
      new TagDeliveryStreamCommand({
        DeliveryStreamName,
        Tags: [{ Key: "stage", Value: "prod" }, { Key: "audited" }],
      }),
    );
    await simAws.firehose().untagDeliveryStream(
      new UntagDeliveryStreamCommand({
        DeliveryStreamName,
        TagKeys: ["team"],
      }),
    );

    // Then it holds the result
    assertArrayEquals(await tagsOf(simAws), ["stage=prod", "audited="]);
  });

  it("lists tags a page at a time", async () => {
    // Given a delivery stream with three tags
    const simAws = new SimAws();
    await createTagged(simAws, { a: "1", b: "2", c: "3" });

    // When they are listed two at a time
    const first = await simAws
      .firehose()
      .listTagsForDeliveryStream(
        new ListTagsForDeliveryStreamCommand({ DeliveryStreamName, Limit: 2 }),
      );
    const second = await simAws.firehose().listTagsForDeliveryStream(
      new ListTagsForDeliveryStreamCommand({
        DeliveryStreamName,
        Limit: 2,
        ExclusiveStartTagKey: first.Tags.at(-1)?.Key,
      }),
    );

    // Then the second page carries on from the first
    assertTrue(first.HasMoreTags);
    assertArrayEquals(
      second.Tags.map(({ Key }) => Key),
      ["c"],
    );
    assertFalse(second.HasMoreTags);
  });

  it("refuses tags Firehose does not take", async () => {
    // Given a delivery stream holding one tag
    const simAws = new SimAws();
    const firehose = simAws.firehose();
    await createTagged(simAws, { team: "orders" });
    const fifty = Array.from({ length: 50 }, (_, index) => ({
      Key: `key-${String(index)}`,
    }));

    // When a request goes over the limit, uses a character it cannot, names
    // nothing or too much, or asks for a page Firehose has not got
    const refusals = await Promise.all(
      [
        async (): Promise<unknown> =>
          firehose.tagDeliveryStream({
            input: { DeliveryStreamName, Tags: fifty },
          }),
        async (): Promise<unknown> =>
          firehose.tagDeliveryStream({
            input: { DeliveryStreamName, Tags: [{ Key: "a*b" }] },
          }),
        async (): Promise<unknown> =>
          firehose.untagDeliveryStream({
            input: { DeliveryStreamName, TagKeys: [] },
          }),
        async (): Promise<unknown> =>
          firehose.listTagsForDeliveryStream({
            input: { DeliveryStreamName, Limit: 51 },
          }),
        async (): Promise<unknown> =>
          firehose.listTagsForDeliveryStream({
            input: { DeliveryStreamName, Limit: 1.5 },
          }),
        async (): Promise<unknown> =>
          firehose.listTagsForDeliveryStream({
            input: { DeliveryStreamName, ExclusiveStartTagKey: "" },
          }),
        async (): Promise<unknown> =>
          firehose.untagDeliveryStream({
            input: { DeliveryStreamName, TagKeys: ["team", ""] },
          }),
        async (): Promise<unknown> =>
          firehose.untagDeliveryStream({
            input: {
              DeliveryStreamName,
              TagKeys: Array.from({ length: 51 }, () => "team"),
            },
          }),
      ].map(async (request) => assertThrowsErrorAsync(request)),
    );

    // Then each is refused, and the tags are as they were
    assertArrayEquals(
      refusals.map(({ name }) => name),
      [
        "LimitExceededException",
        ...Array.from({ length: 7 }, () => "InvalidArgumentException"),
      ],
    );
    assertArrayEquals(await tagsOf(simAws), ["team=orders"]);
  });

  it("needs firehose:TagDeliveryStream to create with tags", async () => {
    // Given a caller allowed to create and to pass Roles, and not to tag
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["firehose:CreateDeliveryStream", "iam:PassRole"] },
      simAws,
    );

    // When it creates a tagged delivery stream
    const error = await assertThrowsErrorAsync(async () =>
      createTagged(simAws, { team: "orders" }, { kind: "arn", arn: role.Arn }),
    );

    // Then tagging is what it is refused
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "firehose:TagDeliveryStream");
  });

  it("gives a policy the delivery stream's tags and the request's", async () => {
    // Given a caller allowed to act on its team's delivery streams, and to set
    // no tag but stage
    const simAws = new SimAws();
    await createTagged(simAws, { team: "orders" });
    const role = await simIamRoleWithPolicyFactory.make(
      { roleName: "OrdersTeam", actions: ["sts:GetCallerIdentity"] },
      simAws,
    );
    await simAws.iam().putRolePolicy({
      input: {
        RoleName: "OrdersTeam",
        PolicyName: "OwnStreams",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Action: "firehose:*",
            Resource: "*",
            Condition: {
              StringEquals: { "aws:ResourceTag/team": "orders" },
              "ForAllValues:StringEquals": { "aws:TagKeys": ["stage"] },
            },
          },
        }),
      },
    });
    const caller: SimAwsCaller = { kind: "arn", arn: role.Arn };
    const tag = async (Key: string): Promise<unknown> =>
      simAws
        .firehose()
        .tagDeliveryStream(
          { input: { DeliveryStreamName, Tags: [{ Key, Value: "x" }] } },
          { caller },
        );

    // When it describes the delivery stream, sets stage, and changes team
    const described = await simAws
      .firehose()
      .describeDeliveryStream(
        new DescribeDeliveryStreamCommand({ DeliveryStreamName }),
        { caller },
      );
    await tag("stage");
    const error = await assertThrowsErrorAsync(async () => tag("team"));

    // Then only the last is refused
    assertIdentical(
      described.DeliveryStreamDescription.DeliveryStreamName,
      DeliveryStreamName,
    );
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
