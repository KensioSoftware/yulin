import { PutRecordCommand as PutKinesisRecordCommand } from "@aws-sdk/client-kinesis";
import {
  assertArrayLength,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { makeFirehoseKinesisSource } from "../../../../test/firehose/firehose-kinesis-source-fixture.js";
import {
  makeFirehoseTransform,
  makeTransformFunction,
  putLines,
  recordText,
  transformedTo,
  type TransformedRecord,
  transformFunctionArn,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseTransformEvent } from "./sim-firehose-transform-event.types.js";

/**
 * Deliver every record in capitals.
 */
function shout(event: SimFirehoseTransformEvent): {
  records: TransformedRecord[];
} {
  return {
    records: event.records.map((record) =>
      transformedTo(record.recordId, recordText(record).toUpperCase()),
    ),
  };
}

describe("The event a Firehose transformation is invoked with", () => {
  it("invokes the function with the event real Firehose sends", async () => {
    // Given a function that keeps what it was invoked with
    const simAws = new SimAws();
    const events: SimFirehoseTransformEvent[] = [];
    const { deliveryStream } = await makeFirehoseTransform(simAws, {
      handler: (event) => {
        events.push(event);

        return shout(event);
      },
    });
    simAws.clock().freeze();
    const arrivedAt = simAws.clock().now().getTime();

    // When a record is put
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the event names the delivery stream and carries the record
    const [event] = events;
    assertArrayLength(events, 1);
    assertIdentical(event?.deliveryStreamArn, deliveryStream.arn);
    assertIdentical(event.region, simAws.defaultRegionName);
    assertUndefined(event.sourceKinesisStreamArn);

    const [record] = event.records;
    assertIdentical(record?.data, Buffer.from("one\n").toString("base64"));
    assertIdentical(record.approximateArrivalTimestamp, arrivedAt);
    assertUndefined(record.kinesisRecordMetadata);
  });

  it("says where on the stream a record from a Kinesis source was", async () => {
    // Given a function on a delivery stream reading a Kinesis stream
    const simAws = new SimAws();
    const events: SimFirehoseTransformEvent[] = [];
    await makeTransformFunction(simAws, (event) => {
      events.push(event);

      return shout(event);
    });
    const { streamName, streamArn } = await makeFirehoseKinesisSource(simAws, {
      destination: {
        RoleARN: `arn:aws:iam::${simAws.defaultAccountId}:root`,
        ProcessingConfiguration: {
          Enabled: true,
          Processors: [
            {
              Type: "Lambda",
              Parameters: [
                {
                  ParameterName: "LambdaArn",
                  ParameterValue: transformFunctionArn(simAws),
                },
              ],
            },
          ],
        },
      },
    });

    // When a record is put onto the stream
    const put = await simAws.kinesis().putRecord(
      new PutKinesisRecordCommand({
        StreamName: streamName,
        PartitionKey: "customer-1",
        Data: new TextEncoder().encode("one\n"),
      }),
    );
    await simAws.clock().advanceBy({ minutes: 2 });

    // Then the event names the stream, and the record its place on it
    const [event] = events;
    const metadata = event?.records[0]?.kinesisRecordMetadata;
    assertIdentical(event?.sourceKinesisStreamArn, streamArn);
    assertIdentical(metadata?.sequenceNumber, put.SequenceNumber);
    assertIdentical(metadata.shardId, put.ShardId);
    assertIdentical(metadata.partitionKey, "customer-1");
  });
});
