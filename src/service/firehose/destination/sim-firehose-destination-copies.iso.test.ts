import {
  CreateDeliveryStreamCommand,
  DescribeDeliveryStreamCommand,
  type ExtendedS3DestinationConfiguration,
} from "@aws-sdk/client-firehose";
import {
  assertFalse,
  assertIdentical,
  assertNonNullable,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimFirehoseDestinationDescription } from "../command/stream/stream.command.js";

describe("What a Firehose destination keeps of the objects it exchanges", () => {
  /**
   * The destination of the only delivery stream.
   */
  async function describedDestination(
    simAws: SimAws,
  ): Promise<
    SimFirehoseDestinationDescription["ExtendedS3DestinationDescription"]
  > {
    const { DeliveryStreamDescription } = await simAws
      .firehose()
      .describeDeliveryStream(
        new DescribeDeliveryStreamCommand({
          DeliveryStreamName: "order-events",
        }),
      );
    const [destination] = DeliveryStreamDescription.Destinations;
    assertNonNullable(destination);

    return destination.ExtendedS3DestinationDescription;
  }

  it("is not changed by the caller changing them", async () => {
    // Given a delivery stream made from a configuration the caller still has
    const simAws = new SimAws();
    const configuration: ExtendedS3DestinationConfiguration = {
      BucketARN: "arn:aws:s3:::order-archive",
      RoleARN: `arn:aws:iam::${simAws.defaultAccountId}:root`,
      CustomTimeZone: "UTC",
      ProcessingConfiguration: { Enabled: false },
    };
    await simAws.firehose().createDeliveryStream(
      new CreateDeliveryStreamCommand({
        DeliveryStreamName: "order-events",
        ExtendedS3DestinationConfiguration: configuration,
      }),
    );

    // When the caller changes that, and changes a description
    configuration.CustomTimeZone = "Asia/Tokyo";
    const first = await describedDestination(simAws);
    Object.assign(first.ProcessingConfiguration ?? {}, { Enabled: true });

    // Then the delivery stream is as it was created
    const second = await describedDestination(simAws);
    assertIdentical(second.CustomTimeZone, "UTC");
    assertFalse(second.ProcessingConfiguration?.Enabled);
  });
});
