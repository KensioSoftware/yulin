import { text } from "node:stream/consumers";

import {
  GetRecordsCommand,
  GetShardIteratorCommand,
} from "@aws-sdk/client-kinesis";
import {
  CreateBucketCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesMachineFactory } from "../../../../test/stepfunctions/states-machine.factory.js";
import {
  deliverOrder,
  eventsRole,
} from "../../../../test/eventbridge/delivered-order.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simFirehoseDeliveryStreamFactory } from "../../firehose/stream/sim-firehose-delivery-stream.factory.js";
import { simKinesisStreamFactory } from "../../kinesis/stream/sim-kinesis-stream.factory.js";

describe("EventBridge delivery as a target's role", () => {
  const scope = "us-east-1:888888888888";

  it("starts an execution of a state machine with the transformed event", async () => {
    // Given a state machine, and a role allowed to start it.
    const simAws = new SimAws();
    const stateMachineArn = await statesMachineFactory.make(
      { roleArn: "arn:aws:iam::888888888888:role/WorkflowRole" },
      simAws,
    );
    const RoleArn = await eventsRole(simAws, "states:StartExecution");

    // When a rule sends it the order id alone.
    const orderId = await deliverOrder(simAws, {
      Arn: stateMachineArn,
      RoleArn,
      InputTransformer: {
        InputPathsMap: { id: "$.detail.orderId" },
        InputTemplate: '{"order": <id>}',
      },
    });

    // Then one execution ran with that input.
    const executions = simAws
      .stepFunctions()
      .inspection()
      .executionsOf(stateMachineArn);

    assertArrayLength(executions, 1);

    const described = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn: executions[0] } });

    assertObjectEquals(JSON.parse(described.input) as object, {
      order: orderId,
    });
  });

  it("records a state machine the role may not start", async () => {
    // Given a role allowed something else.
    const simAws = new SimAws();
    const Arn = await statesMachineFactory.make({}, simAws);
    const RoleArn = await eventsRole(simAws, "states:DescribeExecution");

    // When a rule targets the state machine.
    await deliverOrder(simAws, { Arn, RoleArn });

    // Then nothing ran, and the failure names the action to grant.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertNonNullable(failure);
    assertStringIncludes(failure.message, "states:StartExecution");
  });

  it("records an input a state machine cannot be started with", async () => {
    // Given a template that leaves the event as text that is not JSON.
    const simAws = new SimAws();
    const Arn = await statesMachineFactory.make({}, simAws);
    const RoleArn = await eventsRole(simAws, "states:StartExecution");

    // When a rule targets the state machine with it.
    await deliverOrder(simAws, {
      Arn,
      RoleArn,
      InputTransformer: { InputTemplate: "an order arrived" },
    });

    // Then the failure carries the text that was built.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertNonNullable(failure);
    assertStringIncludes(failure.message, "an order arrived");
  });

  it("puts the event on a stream under the partition key it names", async () => {
    // Given a stream, and a target reading its key out of the event.
    const simAws = new SimAws();

    await simKinesisStreamFactory.make({ streamName: "orders" }, simAws);

    const RoleArn = await eventsRole(simAws, "kinesis:PutRecord");

    // When an order is delivered.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:kinesis:${scope}:stream/orders`,
      RoleArn,
      KinesisParameters: { PartitionKeyPath: "$.detail.orderId" },
      InputPath: "$.detail",
    });

    // Then the record holds the detail, under the order's own id.
    const { ShardIterator } = await simAws.kinesis().getShardIterator(
      new GetShardIteratorCommand({
        StreamName: "orders",
        ShardId: "shardId-000000000000",
        ShardIteratorType: "TRIM_HORIZON",
      }),
    );
    const { Records } = await simAws
      .kinesis()
      .getRecords(new GetRecordsCommand({ ShardIterator }));

    assertArrayLength(Records, 1);
    assertIdentical(Records[0].PartitionKey, orderId);
    assertStringIncludes(Buffer.from(Records[0].Data).toString(), orderId);
  });

  it("falls back to the event id for a partition key", async () => {
    // Given a target whose path finds nothing in the event.
    const simAws = new SimAws();

    await simKinesisStreamFactory.make({ streamName: "orders" }, simAws);

    const RoleArn = await eventsRole(simAws, "kinesis:PutRecord");

    // When an order is delivered.
    await deliverOrder(simAws, {
      Arn: `arn:aws:kinesis:${scope}:stream/orders`,
      RoleArn,
      KinesisParameters: { PartitionKeyPath: "$.detail.customer" },
      InputPath: "$.id",
    });

    // Then the key is the id the record carries.
    const { ShardIterator } = await simAws.kinesis().getShardIterator(
      new GetShardIteratorCommand({
        StreamName: "orders",
        ShardId: "shardId-000000000000",
        ShardIteratorType: "TRIM_HORIZON",
      }),
    );
    const { Records } = await simAws
      .kinesis()
      .getRecords(new GetRecordsCommand({ ShardIterator }));

    assertArrayLength(Records, 1);
    assertIdentical(
      Buffer.from(Records[0].Data).toString(),
      JSON.stringify(Records[0].PartitionKey),
    );
  });

  it("records a stream that is not there", async () => {
    // Given a target naming a stream nobody created.
    const simAws = new SimAws();
    const RoleArn = await eventsRole(simAws, "kinesis:PutRecord");

    // When an order is delivered.
    await deliverOrder(simAws, {
      Arn: `arn:aws:kinesis:${scope}:stream/orders`,
      RoleArn,
    });

    // Then the failure says so.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertNonNullable(failure);
    assertStringIncludes(failure.message, "was not found");
  });

  it("puts the event on a delivery stream", async () => {
    // Given a delivery stream writing to a bucket, and a role that may put
    // records onto it.
    const simAws = new SimAws();

    await simAws
      .s3()
      .createBucket(new CreateBucketCommand({ Bucket: "order-archive" }));
    await simFirehoseDeliveryStreamFactory.make(
      { deliveryStreamName: "order-events", bucketName: "order-archive" },
      simAws,
    );

    const RoleArn = await eventsRole(simAws, "firehose:PutRecord");

    // When an order is delivered and the buffer interval passes.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:firehose:${scope}:deliverystream/order-events`,
      RoleArn,
    });

    await simAws.clock().advanceBy({ seconds: 61 });
    await simAws.backgroundTasksComplete();

    // Then the bucket holds the event.
    const { Contents = [] } = await simAws
      .s3()
      .listObjectsV2(new ListObjectsV2Command({ Bucket: "order-archive" }));

    assertArrayLength(Contents, 1);

    const object = await simAws
      .s3()
      .getObject(
        new GetObjectCommand({ Bucket: "order-archive", Key: Contents[0].Key }),
      );

    assertNonNullable(object.Body);
    assertStringIncludes(await text(object.Body), orderId);
  });

  it("gives up at once on overrides an event cannot fill in", async () => {
    // Given ECS targets reading overrides the order event does not carry.
    const inputs = [
      { InputPath: "$.detail.overrides" },
      {
        InputTransformer: {
          InputPathsMap: { overrides: "$.detail.overrides" },
          InputTemplate: "<overrides>",
        },
      },
    ];

    for (const input of inputs) {
      const simAws = new SimAws();
      // oxlint-disable-next-line no-await-in-loop
      const RoleArn = await eventsRole(simAws, "ecs:RunTask");

      // When an order is delivered to a target allowing retries.
      // oxlint-disable-next-line no-await-in-loop
      await deliverOrder(simAws, {
        Arn: `arn:aws:ecs:${scope}:cluster/default`,
        RoleArn,
        EcsParameters: { TaskDefinitionArn: "nightly" },
        RetryPolicy: { MaximumRetryAttempts: 3 },
        ...input,
      });

      // Then the delivery has failed already, with no retry to wait for.
      const [failure] = simAws.eventBridge().deliveryFailures;

      assertNonNullable(failure);
      assertStringIncludes(failure.message, "overrides an ECS task runs with");
    }
  });
});
