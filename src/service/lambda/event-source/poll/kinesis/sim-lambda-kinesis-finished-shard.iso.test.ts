import { setTimeout as wait } from "node:timers/promises";

import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  putOrderAt,
  splitOrders,
} from "../../../../../../test/kinesis/kinesis-shards.js";
import {
  kinesisPollingActions,
  simAwsWithKinesisEventSource,
} from "../../../../../../test/lambda/kinesis-event-source-fixture.js";
import { SimAws } from "../../../../aws/sim-aws.js";

describe("A Kinesis shard a Lambda event source mapping has finished", () => {
  it("is not read again by a wake-up from during its last batch", async () => {
    // Given a function that puts order-2 on its shard and splits it when given
    // order-1, and puts order-3 on a child when given order-2.
    const simAws = new SimAws();
    let calls = 0;
    const { events } = await simAwsWithKinesisEventSource({
      simAws,
      roleActions: [...kinesisPollingActions, "kinesis:SplitShard"],
      handlerResult: async () => {
        calls += 1;

        if (calls === 1) {
          await putOrderAt(simAws, "order-2", "0");
          await splitOrders(simAws);
        } else if (calls === 2) {
          await putOrderAt(simAws, "order-3", "0");
          // Long enough for the put to wake the shard this call is reading.
          await wait(20);
        }
      },
    });

    // When order-1 is put, and the wait in the function has passed.
    await putOrderAt(simAws, "order-1", "0");
    await simAws.clock().advanceBy({ seconds: 5 });
    await simAws.clock().advanceBy({ seconds: 5 });

    // Then each record is delivered once, the parent's last one included.
    const delivered = events
      .flatMap((event) => event.Records)
      .map(({ kinesis }) => Buffer.from(kinesis.data, "base64").toString());
    assertIdentical(delivered.join(" "), "order-1 order-2 order-3");
  });
});
