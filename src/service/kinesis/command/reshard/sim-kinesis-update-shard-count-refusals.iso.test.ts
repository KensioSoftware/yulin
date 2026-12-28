import {
  assertIdentical,
  assertInstanceOf,
  assertThrowsError,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { scaleOrders } from "../../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimKinesisInvalidArgumentException,
  SimKinesisLimitExceededException,
} from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";
import { simKinesisScaledShardCount } from "./sim-kinesis-reshard-inputs.js";

describe("What simulated Kinesis refuses to scale", () => {
  it.each([{ target: 9 }, { target: 1 }, { target: 0 }, { target: undefined }])(
    "refuses to scale 4 shards to $target",
    async ({ target }) => {
      // Given a stream with four shards.
      const simAws = new SimAws();
      await simKinesisStreamFactory.make({ shardCount: 4 }, simAws);

      // When it is scaled past double, below half, or to no count at all.
      const error = await assertThrowsErrorAsync(async () =>
        scaleOrders(simAws, target),
      );

      // Then the update is refused.
      assertInstanceOf(error, SimKinesisInvalidArgumentException);
    },
  );

  it("refuses a scaling type other than UNIFORM_SCALING", async () => {
    // Given a stream.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    // When it is scaled with no scaling type.
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().updateShardCount({
        input: { StreamName: "orders", TargetShardCount: 2 },
      }),
    );

    // Then the update is refused.
    assertInstanceOf(error, SimKinesisInvalidArgumentException);
  });

  it("refuses an eleventh update in a day", async () => {
    // Given a stream scaled ten times today.
    const simAws = new SimAws();
    await simKinesisStreamFactory.make({}, simAws);

    for (const target of [2, 1, 2, 1, 2, 1, 2, 1, 2, 1]) {
      // oxlint-disable-next-line no-await-in-loop
      await scaleOrders(simAws, target);
    }

    // When it is scaled again, and once more a day later.
    const error = await assertThrowsErrorAsync(async () =>
      scaleOrders(simAws, 2),
    );
    await simAws.clock().advanceBy({ hours: 24 });
    const later = await scaleOrders(simAws, 2);

    // Then the first is refused and the second goes through.
    assertInstanceOf(error, SimKinesisLimitExceededException);
    assertIdentical(later.TargetShardCount, 2);
  });

  it("takes a stream of more than 10,000 shards only below that", () => {
    // Given a stream that splits have taken to 10,001 shards.
    const current = 10_001;

    // When it is scaled to 10,000 shards, and to one fewer.
    const error = assertThrowsError(() =>
      simKinesisScaledShardCount(10_000, current),
    );
    const scaled = simKinesisScaledShardCount(9999, current);

    // Then only the second goes through.
    assertInstanceOf(error, SimKinesisInvalidArgumentException);
    assertIdentical(scaled, 9999);
  });
});
