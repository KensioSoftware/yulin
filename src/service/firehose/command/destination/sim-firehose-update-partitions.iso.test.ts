import { UpdateDestinationCommand } from "@aws-sdk/client-firehose";
import { assertArrayEmpty, assertStringStartsWith } from "@kensio/smartass";
import { describe, it } from "vitest";

import { deliveredObjectKeys } from "../../../../../test/firehose/firehose-delivery-fixture.js";
import {
  makeFirehoseTransform,
  putLines,
} from "../../../../../test/firehose/firehose-transform-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("Updating a partitioned Firehose destination", () => {
  it("keeps partitioned records under the prefix they were sorted by", async () => {
    // Given a delivery stream partitioning by customer, holding one order
    const simAws = new SimAws();
    const { bucketName } = await makeFirehoseTransform(simAws, {
      handler: ({ records }) => ({
        records: records.map(({ recordId, data }) => ({
          recordId,
          result: "Ok",
          data,
          metadata: { partitionKeys: { customer: "eu", region: "us" } },
        })),
      }),
      prefix: "customer=!{partitionKeyFromLambda:customer}/",
      destination: {
        ErrorOutputPrefix: "errors/!{firehose:error-output-type}/",
        DynamicPartitioningConfiguration: { Enabled: true },
        BufferingHints: { IntervalInSeconds: 300, SizeInMBs: 64 },
      },
    });
    await putLines(simAws, "one\n");
    await simAws.clock().advanceBy({ minutes: 2 });

    // When the prefix moves to another key and a second order arrives
    await simAws.firehose().updateDestination(
      new UpdateDestinationCommand({
        DeliveryStreamName: "order-events",
        CurrentDeliveryStreamVersionId: "1",
        DestinationId: "destinationId-000000000001",
        ExtendedS3DestinationUpdate: {
          Prefix: "region=!{partitionKeyFromLambda:region}/",
        },
      }),
    );
    await putLines(simAws, "two\n");
    await simAws.clock().advanceBy({ minutes: 10 });

    // Then each is under the prefix in force when it was sorted
    const [first = "", second = "", ...others] = await deliveredObjectKeys(
      simAws,
      bucketName,
    );
    assertStringStartsWith(first, "customer=eu/");
    assertStringStartsWith(second, "region=us/");
    assertArrayEmpty(others);
  });
});
