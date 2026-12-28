import { assertArrayEmpty, assertUndefined } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimRealClock } from "../../../util/clock/sim-clock.js";
import { SimLogsEventExpiry } from "../group/sim-logs-event-expiry.js";
import { SimLogsLogStream } from "./sim-logs-log-stream.js";

describe("SimLogsLogStream", () => {
  it("takes nothing from an empty batch", () => {
    // Given a stream that has never taken a batch.
    const stream = new SimLogsLogStream({
      logStreamName: "stream-a",
      arn: "arn:aws:logs:us-east-1:111111111111:log-group:orders:log-stream:stream-a",
      creationTime: 1000,
      expiry: new SimLogsEventExpiry(new SimRealClock()),
    });

    // When an empty batch is appended.
    stream.append([], 2000);

    // Then the stream is left as it was, rather than looking like it took a
    // batch it has nothing from.
    assertArrayEmpty(stream.events);
    assertUndefined(stream.lastIngestionTime);
    assertUndefined(stream.uploadSequenceToken);
  });
});
