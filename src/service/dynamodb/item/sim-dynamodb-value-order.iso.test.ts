import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import { compareSimDynamoDbTexts } from "./sim-dynamodb-value-order.js";

describe("Simulated DynamoDB text order", () => {
  const texts = [
    "",
    "a",
    "ab",
    "b",
    "é",
    "目录",
    "\u{D7FF}",
    "\u{E000}",
    "\u{FFFD}",
    "\u{1F600}",
    "\u{1F601}",
    "a\u{1F600}",
    "a\u{FFFD}",
  ];

  it.each(texts)("orders %j as its UTF-8 bytes are ordered", (first) => {
    for (const second of texts) {
      // Given two strings, and the order of their UTF-8 bytes.
      const expected = Buffer.compare(
        Buffer.from(first, "utf8"),
        Buffer.from(second, "utf8"),
      );

      // When they are compared.
      const order = compareSimDynamoDbTexts(first, second);

      // Then they come out in the same order.
      assertIdentical(Math.sign(order), expected);
    }
  });
});
