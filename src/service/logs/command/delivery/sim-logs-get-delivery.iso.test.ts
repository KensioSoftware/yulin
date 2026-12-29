import {
  CloudWatchLogsClient,
  CreateDeliveryCommand,
  GetDeliveryCommand,
  GetDeliveryDestinationCommand,
  GetDeliverySourceCommand,
  PutDeliveryDestinationCommand,
  PutDeliverySourceCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simLogsDeliveryDistributionArn } from "../../../../../test/logs/delivery-distribution-fixture.js";
import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimLogsResourceNotFoundException } from "../../error/sim-logs.error.js";

describe("SimLogs GetDelivery", () => {
  it("answers with each delivery resource as it was put", async () => {
    // Given a delivery source joined to a destination.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchLogsClient);

    const client = new CloudWatchLogsClient({ region: "us-east-1" });
    const suffix = faker.string.uuid();
    const resourceArn = await simLogsDeliveryDistributionArn(simSdk.simAws);
    const { deliverySource } = await client.send(
      new PutDeliverySourceCommand({
        name: `source-${suffix}`,
        resourceArn,
        logType: "ACCESS_LOGS",
      }),
    );
    const { deliveryDestination } = await client.send(
      new PutDeliveryDestinationCommand({
        name: `destination-${suffix}`,
        deliveryDestinationConfiguration: {
          destinationResourceArn: `arn:aws:s3:::logs-${suffix}`,
        },
      }),
    );
    const { delivery } = await client.send(
      new CreateDeliveryCommand({
        deliverySourceName: deliverySource?.name,
        deliveryDestinationArn: deliveryDestination?.arn,
      }),
    );

    assertNonNullable(deliverySource);
    assertNonNullable(deliveryDestination);
    assertNonNullable(delivery);

    // When each is read back on its own.
    const source = await client.send(
      new GetDeliverySourceCommand({ name: deliverySource.name }),
    );
    const destination = await client.send(
      new GetDeliveryDestinationCommand({ name: deliveryDestination.name }),
    );
    const joined = await client.send(
      new GetDeliveryCommand({ id: delivery.id }),
    );

    // Then the answers match what was created.
    assertObjectEquals({ ...source.deliverySource }, { ...deliverySource });
    assertObjectEquals(
      { ...destination.deliveryDestination },
      { ...deliveryDestination },
    );
    assertIdentical(joined.delivery?.arn, delivery.arn);
  });

  it("refuses one that is not there", async () => {
    // Given no delivery resources.
    const logs = new SimAws().logs();
    const name = faker.string.uuid();

    // When each is asked for.
    const errors = [
      await assertThrowsErrorAsync(
        async () =>
          await logs.getDeliverySource(new GetDeliverySourceCommand({ name })),
      ),
      await assertThrowsErrorAsync(
        async () =>
          await logs.getDeliveryDestination(
            new GetDeliveryDestinationCommand({ name }),
          ),
      ),
      await assertThrowsErrorAsync(
        async () =>
          await logs.getDelivery(new GetDeliveryCommand({ id: name })),
      ),
    ];

    // Then each is reported missing.
    for (const error of errors) {
      assertInstanceOf(error, SimLogsResourceNotFoundException);
    }
  });
});
