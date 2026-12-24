import {
  assertArrayEquals,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simEventJsonPathValue } from "./sim-event-json-path.js";

describe("Reading a JSON path out of an event", () => {
  const event = {
    "detail-type": "OrderPlaced",
    detail: {
      orderId: "order-1",
      "ship to": "Leeds",
      items: [{ sku: "a" }, { sku: "b" }],
    },
  };

  it("reads fields by dot, by quoted bracket and by index", () => {
    // Given an event with a hyphen, a space and a list among its fields.
    // When each is named the way EventBridge writes it.
    // Then each path finds its own value.
    assertIdentical(
      simEventJsonPathValue(event, "$.detail.orderId"),
      "order-1",
    );
    assertIdentical(
      simEventJsonPathValue(event, "$.detail-type"),
      "OrderPlaced",
    );
    assertIdentical(
      simEventJsonPathValue(event, "$.detail['ship to']"),
      "Leeds",
    );
    assertIdentical(simEventJsonPathValue(event, "$.detail.items[1].sku"), "b");
    assertIdentical(simEventJsonPathValue(event, "$"), event);
  });

  it("answers a wildcard with the list of everything it matched", () => {
    // Given a path asking for one field of every item.
    const skus = simEventJsonPathValue(event, "$.detail.items[*].sku");

    // Then both come back in order.
    assertArrayEquals(skus as string[], ["a", "b"]);
  });

  it("finds nothing at a path the event does not have or cannot be read", () => {
    // Given a missing field, a step into a string, a path without its root
    // and a filter expression.
    const paths = [
      "$.detail.total",
      "$.detail.orderId.length",
      "detail.orderId",
      "$.detail.items[?(@.sku)]",
      "$.detail.nothing.*",
    ];

    // Then none of them finds a value.
    for (const path of paths) {
      assertUndefined(simEventJsonPathValue(event, path));
    }
  });
});
