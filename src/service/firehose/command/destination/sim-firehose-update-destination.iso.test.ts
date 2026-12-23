import {
  DescribeDeliveryStreamCommand,
  UpdateDestinationCommand,
  type UpdateDestinationCommandInput,
} from "@aws-sdk/client-firehose";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertStringStartsWith,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliveredObjectKeys,
  makeFirehoseDelivery,
} from "../../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
} from "../../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";

describe("Updating a Firehose destination", () => {
  /**
   * Send an update against the delivery stream's first version, unless the
   * test says otherwise.
   */
  async function update(
    simAws: SimAws,
    input: Partial<UpdateDestinationCommandInput>,
    caller?: SimAwsCaller,
  ): Promise<void> {
    await simAws.firehose().updateDestination(
      new UpdateDestinationCommand({
        DeliveryStreamName: "order-events",
        CurrentDeliveryStreamVersionId: "1",
        DestinationId: "destinationId-000000000001",
        ...input,
      }),
      caller && { caller },
    );
  }

  it("changes the fields it names and leaves the rest", async () => {
    // Given a delivery stream with a prefix
    const simAws = new SimAws();
    await makeFirehoseDelivery(simAws, { prefix: "orders/" });

    // When its buffering and compression are updated
    await update(simAws, {
      ExtendedS3DestinationUpdate: {
        BufferingHints: { IntervalInSeconds: 120, SizeInMBs: 10 },
        CompressionFormat: "GZIP",
      },
    });

    // Then it reports both, the prefix it had, and a new version
    const described = await simAws.firehose().describeDeliveryStream(
      new DescribeDeliveryStreamCommand({
        DeliveryStreamName: "order-events",
      }),
    );
    const { VersionId, Destinations } = described.DeliveryStreamDescription;
    const s3 = Destinations[0]?.ExtendedS3DestinationDescription;
    assertIdentical(VersionId, "2");
    assertIdentical(s3?.Prefix, "orders/");
    assertIdentical(s3.CompressionFormat, "GZIP");
    assertIdentical(s3.BufferingHints.IntervalInSeconds, 120);
  });

  it("delivers records it was already holding the new way", async () => {
    // Given a delivery stream holding a record
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseDelivery(simAws, {
      prefix: "old/",
    });
    await putLines(simAws, "one\n");

    // When the prefix changes before the buffer is due
    await update(simAws, { ExtendedS3DestinationUpdate: { Prefix: "new/" } });
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the Object is under the new one, with the new version in its key
    const [key = ""] = await deliveredObjectKeys(simAws, bucketName);
    assertStringStartsWith(key, "new/");
    assertStringIncludes(key, "order-events-2-");
  });

  it("delivers records waiting for a function that is taken away", async () => {
    // Given a record waiting to be transformed
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: () => ({ records: [] }),
    });
    await putLines(simAws, "one\n");

    // When processing is switched off
    await update(simAws, {
      ExtendedS3DestinationUpdate: {
        ProcessingConfiguration: { Enabled: false },
      },
    });
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then it is delivered as it is
    const keys = await deliveredObjectKeys(simAws, bucketName);
    assertArrayLength(keys, 1);
    assertStringStartsWith(keys[0], "orders/2");
  });

  it("refuses an update written against another version", async () => {
    // Given a delivery stream that has been updated once
    const simAws = new SimAws();
    await makeFirehoseDelivery(simAws);
    await update(simAws, { ExtendedS3DestinationUpdate: { Prefix: "a/" } });

    // When a second update names the first version
    const error = await assertThrowsErrorAsync(async () =>
      update(simAws, { ExtendedS3DestinationUpdate: { Prefix: "b/" } }),
    );

    // Then it is refused, and the first stands
    assertIdentical(error.name, "ConcurrentModificationException");
    assertIdentical(
      simAws.firehose().findDeliveryStream("order-events")?.destination.prefix,
      "a/",
    );
  });

  it("refuses what an update cannot change", async () => {
    // Given a delivery stream with a source backup
    const simAws = new SimAws();
    const root = `arn:aws:iam::${simAws.defaultAccountId}:root`;
    await makeFirehoseDelivery(simAws, {
      destination: {
        S3BackupMode: "Enabled",
        S3BackupConfiguration: {
          BucketARN: "arn:aws:s3:::order-archive",
          RoleARN: root,
        },
      },
    });

    // When updates switch it off, start partitioning, name another
    // destination, or carry nothing
    const updates: readonly Partial<UpdateDestinationCommandInput>[] = [
      { ExtendedS3DestinationUpdate: { S3BackupMode: "Disabled" } },
      {
        ExtendedS3DestinationUpdate: {
          Prefix: "!{partitionKeyFromLambda:customer}/",
          DynamicPartitioningConfiguration: { Enabled: true },
        },
      },
      { DestinationId: "destinationId-000000000002" },
      { SplunkDestinationUpdate: {} },
      {},
      // oxlint-disable-next-line typescript/no-deprecated -- the older field is still taken
      { ExtendedS3DestinationUpdate: {}, S3DestinationUpdate: {} },
    ];
    const refusals = await Promise.all(
      updates.map(async (input) =>
        assertThrowsErrorAsync(async () => update(simAws, input)),
      ),
    );

    // Then each is refused
    assertArrayEquals(
      refusals.map(({ name }) => name),
      [
        "InvalidArgumentException",
        "InvalidArgumentException",
        "InvalidArgumentException",
        "SimFirehoseUnsimulatedDestination",
        "InvalidArgumentException",
        "InvalidArgumentException",
      ],
    );
    assertStringIncludes(
      refusals[1]?.message ?? "",
      "cannot be switched on or off",
    );

    // And a change to the backup itself still goes through
    await update(simAws, {
      ExtendedS3DestinationUpdate: { S3BackupUpdate: { Prefix: "source/" } },
    });
    assertIdentical(
      simAws.firehose().findDeliveryStream("order-events")?.destination.backup
        ?.prefix,
      "source/",
    );
  });

  it("authorizes the Role of a source backup it switches on", async () => {
    // Given a delivery stream with a source backup configured and off
    const simAws = new SimAws();
    const root = `arn:aws:iam::${simAws.defaultAccountId}:root`;
    await makeFirehoseDelivery(simAws, {
      destination: {
        S3BackupMode: "Disabled",
        S3BackupConfiguration: {
          BucketARN: "arn:aws:s3:::order-archive",
          RoleARN: root,
        },
      },
    });
    const role = await simIamRoleWithPolicyFactory.make(
      { roleName: "Operator", actions: ["firehose:UpdateDestination"] },
      simAws,
    );
    const caller: SimAwsCaller = { kind: "arn", arn: role.Arn };
    const enable: Partial<UpdateDestinationCommandInput> = {
      ExtendedS3DestinationUpdate: { S3BackupMode: "Enabled" },
    };

    // When a caller who cannot pass the Role switches it on
    const error = await assertThrowsErrorAsync(async () =>
      update(simAws, enable, caller),
    );

    // Then it is refused
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "iam:PassRole");
  });

  it("authorizes the update and the Role it hands over", async () => {
    // Given a caller allowed to update and not to pass a Role
    const simAws = new SimAws();
    const { roleArn } = await makeFirehoseDelivery(simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { roleName: "Operator", actions: ["firehose:UpdateDestination"] },
      simAws,
    );
    const caller: SimAwsCaller = { kind: "arn", arn: role.Arn };

    // When it names a Role, and when it does not
    const error = await assertThrowsErrorAsync(async () =>
      update(
        simAws,
        { ExtendedS3DestinationUpdate: { RoleARN: roleArn } },
        caller,
      ),
    );
    await update(
      simAws,
      { ExtendedS3DestinationUpdate: { Prefix: "orders/" } },
      caller,
    );

    // Then only the first needed iam:PassRole
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "iam:PassRole");
  });
});
