import { setTimeout as delay } from "node:timers/promises";
import {
  assertArrayEmpty,
  assertIdentical,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { mapWithLimit } from "./map-with-limit.js";

describe("mapWithLimit", () => {
  it("keeps to the limit and gives results in item order", async () => {
    // Given items whose work finishes in the opposite order to the items.
    const items = [5, 4, 3, 2, 1, 0];
    let inProgress = 0;
    let mostInProgress = 0;

    // When they are mapped two at a time.
    const results = await mapWithLimit(items, 2, async (item) => {
      inProgress += 1;
      mostInProgress = Math.max(mostInProgress, inProgress);
      await delay(item);
      inProgress -= 1;
      return item * 10;
    });

    // Then two were in progress at the busiest moment.
    assertIdentical(mostInProgress, 2);

    // And the results line up with the items.
    assertIdentical(results.join(","), "50,40,30,20,10,0");
  });

  it("maps no items to no results", async () => {
    // Given nothing to map, when it is mapped.
    const results = await mapWithLimit([], 2, async () => {
      await delay(0);
    });

    // Then there are no results.
    assertArrayEmpty(results);
  });

  it("rejects with the failure of an item", async () => {
    // Given an item whose work fails, when the items are mapped.
    const error = await assertThrowsErrorAsync(async () => {
      await mapWithLimit(["fine", "broken"], 1, async (item) => {
        await delay(0);
        if (item === "broken") {
          throw new Error(`${item} item`);
        }
      });
    });

    // Then the caller gets that failure.
    assertIdentical(error.message, "broken item");
  });
});
