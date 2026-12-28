import {
  AddTagsToStreamCommand,
  CreateStreamCommand,
  DescribeStreamCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-kinesis";
import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("What IAM sees of a simulated Kinesis tag request", () => {
  it("gives a policy the tags a request adds", async () => {
    // Given a Role that may only tag streams as belonging to its own team.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["kinesis:CreateStream", "kinesis:AddTagsToStream"],
        condition: { StringEquals: { "aws:RequestTag/team": "orders" } },
      },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;

    // When it tags a stream and creates one, each with its own team and then
    // with another.
    await simAws.kinesis().addTagsToStream(
      new AddTagsToStreamCommand({
        StreamName: "orders",
        Tags: { team: "orders" },
      }),
      { caller },
    );
    const tagging = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().addTagsToStream(
        new AddTagsToStreamCommand({
          StreamName: "orders",
          Tags: { team: "billing" },
        }),
        { caller },
      ),
    );
    await simAws.kinesis().createStream(
      new CreateStreamCommand({
        StreamName: "refunds",
        Tags: { team: "orders" },
      }),
      { caller },
    );
    const creating = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().createStream(
        new CreateStreamCommand({
          StreamName: "invoices",
          Tags: { team: "billing" },
        }),
        { caller },
      ),
    );

    // Then only the requests carrying its own team go through.
    assertIdentical(stream.tags["team"], "orders");
    assertInstanceOf(tagging, SimIamAccessDenied);
    assertInstanceOf(creating, SimIamAccessDenied);
    assertUndefined(simAws.kinesis().findStream("invoices"));
  });

  it("gives a policy the keys a request removes", async () => {
    // Given a stream with two tags, and a Role that may take off one of them.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    stream.resourceTags.apply({ team: "orders", stage: "test" });
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["kinesis:UntagResource"],
        condition: { "ForAllValues:StringEquals": { "aws:TagKeys": "stage" } },
      },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;

    // When it takes off each in turn.
    await simAws.kinesis().untagResource(
      new UntagResourceCommand({
        ResourceARN: stream.arn,
        TagKeys: ["stage"],
      }),
      { caller },
    );
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().untagResource(
        new UntagResourceCommand({
          ResourceARN: stream.arn,
          TagKeys: ["team"],
        }),
        { caller },
      ),
    );

    // Then the one it may not take off stays.
    assertInstanceOf(error, SimIamAccessDenied);
    assertIdentical(Object.keys(stream.tags).join(","), "team");
  });

  it("refuses a stream name where a stream ARN belongs", async () => {
    // Given a Role that may do anything to any stream.
    const simAws = new SimAws();
    const stream = await simKinesisStreamFactory.make({}, simAws);
    stream.resourceTags.apply({ team: "orders" });
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["kinesis:*"] },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;

    // When it names a stream by its bare name in the place of an ARN.
    const untagging = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().untagResource(
        new UntagResourceCommand({
          ResourceARN: "orders",
          TagKeys: ["team"],
        }),
        { caller },
      ),
    );
    const describing = await assertThrowsErrorAsync(async () =>
      simAws
        .kinesis()
        .describeStream(new DescribeStreamCommand({ StreamARN: "orders" }), {
          caller,
        }),
    );

    // Then neither reaches the stream, whatever a policy on its ARN says.
    assertInstanceOf(untagging, SimKinesisInvalidArgumentException);
    assertInstanceOf(describing, SimKinesisInvalidArgumentException);
    assertIdentical(stream.tags["team"], "orders");
  });
});
