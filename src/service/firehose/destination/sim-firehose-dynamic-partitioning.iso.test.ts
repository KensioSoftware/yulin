import {
  assertArrayLength,
  assertIdentical,
  assertStringIncludes,
  assertStringStartsWith,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliveredObjectBody,
  deliveredObjectKeys,
  makeFirehoseDelivery,
} from "../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
  recordText,
  transformFunctionArn,
} from "../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseS3DestinationInput } from "./sim-firehose-s3-destination.js";

const megabyte = 1024 * 1024;

describe("Firehose dynamic partitioning", () => {
  /**
   * The refusal a destination is created with.
   */
  async function refusalOf(
    destination: SimFirehoseS3DestinationInput,
  ): Promise<Error> {
    return await assertThrowsErrorAsync(async () =>
      makeFirehoseDelivery(new SimAws(), { destination }),
    );
  }

  it("partitions Objects by the keys a transformation gives", async () => {
    // Given a function that partitions orders by customer
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => ({
        records: records.map((record) => ({
          recordId: record.recordId,
          result: "Ok",
          data: record.data,
          metadata: {
            partitionKeys: { customer: recordText(record).split(":", 1)[0] },
          },
        })),
      }),
      prefix: "customer=!{partitionKeyFromLambda:customer}/",
      destination: {
        ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
        DynamicPartitioningConfiguration: { Enabled: true },
        BufferingHints: { IntervalInSeconds: 60, SizeInMBs: 64 },
      },
    });

    // When two customers order, and one order names no customer
    await putLines(simAws, "acme:1\n", "bolt:1\n", "acme:2\n", ":3\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then each customer has an Object of their own orders
    const keys = await deliveredObjectKeys(simAws, bucketName);
    const acme = keys.find((key) => key.startsWith("customer=acme/"));
    const bolt = keys.find((key) => key.startsWith("customer=bolt/"));
    const failed = keys.find((key) => key.startsWith("errors/"));
    assertArrayLength(keys, 3);
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, acme),
      "acme:1\nacme:2\n",
    );
    assertIdentical(
      await deliveredObjectBody(simAws, bucketName, bolt),
      "bolt:1\n",
    );

    // And the one with no customer is on the error output
    assertStringIncludes(
      await deliveredObjectBody(simAws, bucketName, failed),
      "DynamicPartitioning.MetadataExtractionFailed",
    );
  });

  it("refuses a Lambda partition key with no function to set it", async () => {
    // Given a destination partitioning by a key from Lambda, with no processor
    const destination = {
      Prefix: "!{partitionKeyFromLambda:customer}/",
      ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
      DynamicPartitioningConfiguration: { Enabled: true },
      BufferingHints: { SizeInMBs: 64 },
    };

    // When a delivery stream is created with it
    const refused = await refusalOf(destination);

    // Then it is refused for the function it needs
    assertIdentical(refused.name, "InvalidArgumentException");
    assertStringIncludes(refused.message, "Lambda processor");
  });

  it("fails a record whose partition key is not a plain value", async () => {
    // Given a function that answers with an object for a key
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => ({
        records: records.map(({ recordId, data }) => ({
          recordId,
          result: "Ok",
          data,
          metadata: { partitionKeys: { customer: { id: "acme" } } },
        })),
      }),
      prefix: "customer=!{partitionKeyFromLambda:customer}/",
      destination: {
        ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
        DynamicPartitioningConfiguration: { Enabled: true },
        BufferingHints: { IntervalInSeconds: 60, SizeInMBs: 64 },
      },
    });

    // When a record goes through it
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 3 });

    // Then the record is on the error output
    const [key = ""] = await deliveredObjectKeys(simAws, bucketName);
    assertStringStartsWith(key, "errors/processing-failed/");
  });

  it("holds a partitioning destination to larger buffers", async () => {
    // Given a partitioning destination
    const partitioning = {
      Prefix: "!{partitionKeyFromLambda:customer}/",
      ProcessingConfiguration: {
        Enabled: true,
        Processors: [
          {
            Type: "Lambda",
            Parameters: [
              {
                ParameterName: "LambdaArn",
                ParameterValue: transformFunctionArn(new SimAws()),
              },
            ],
          },
        ],
      },
      ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
      DynamicPartitioningConfiguration: { Enabled: true },
    };

    // When it declares a buffer under 64 MB, and when it declares none
    const refused = await refusalOf({
      ...partitioning,
      BufferingHints: { SizeInMBs: 5 },
    });
    const { deliveryStream } = await makeFirehoseDelivery(new SimAws(), {
      destination: { ...partitioning, BufferingHints: {} },
    });

    // Then the first is refused and the second has the larger default
    assertIdentical(refused.name, "InvalidArgumentException");
    assertStringIncludes(refused.message, "SizeInMBs");
    assertIdentical(
      deliveryStream.destination.bufferingHints.sizeInBytes,
      128 * megabyte,
    );
  });
});
