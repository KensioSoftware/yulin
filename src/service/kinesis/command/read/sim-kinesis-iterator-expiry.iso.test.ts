import { GetRecordsCommand } from "@aws-sdk/client-kinesis";
import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  oldestIterator,
  orderIdsIn,
  putOrderAt,
} from "../../../../../test/kinesis/kinesis-shards.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimKinesisExpiredIteratorException } from "../../error/sim-kinesis.error.js";
import { simKinesisStreamFactory } from "../../stream/sim-kinesis-stream.factory.js";

describe("When a simulated Kinesis shard iterator expires", () => {
  it("refuses an iterator more than five minutes old", async () => {
    // Given an iterator onto a shard holding one record.
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simKinesisStreamFactory.make({}, simAws);
    await putOrderAt(simAws, "order-1", "0");
    const ShardIterator = await oldestIterator(simAws);

    // When it is used at five minutes, and again a second later.
    await simAws.clock().advanceBy({ minutes: 5 });
    const read = await simAws
      .kinesis()
      .getRecords(new GetRecordsCommand({ ShardIterator }));
    await simAws.clock().advanceBy({ seconds: 1 });
    const error = await assertThrowsErrorAsync(async () =>
      simAws.kinesis().getRecords(new GetRecordsCommand({ ShardIterator })),
    );

    // Then only the later read is refused.
    assertIdentical(orderIdsIn(read), "order-1");
    assertInstanceOf(error, SimKinesisExpiredIteratorException);
    assertStringIncludes(error.message, "Iterator expired");
  });

  it("starts the five minutes again with each iterator it hands back", async () => {
    // Given a consumer that read a shard four minutes ago.
    const simAws = new SimAws();
    simAws.clock().freeze();
    await simKinesisStreamFactory.make({}, simAws);
    const ShardIterator = await oldestIterator(simAws);
    await simAws.clock().advanceBy({ minutes: 4 });
    const first = await simAws
      .kinesis()
      .getRecords(new GetRecordsCommand({ ShardIterator }));

    // When it reads on four minutes later, eight after it started.
    await simAws.clock().advanceBy({ minutes: 4 });
    await putOrderAt(simAws, "order-1", "0");
    const second = await simAws
      .kinesis()
      .getRecords(
        new GetRecordsCommand({ ShardIterator: first.NextShardIterator }),
      );

    // Then the iterator it was handed still works.
    assertIdentical(orderIdsIn(second), "order-1");
  });
});
