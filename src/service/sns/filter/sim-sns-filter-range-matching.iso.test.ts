import { assertFalse, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simSnsFilterMatchesAttributes,
  simSnsFilterMatchesBody,
  simSnsStringAttribute,
} from "../../../../test/sns/filter-fixture.js";
import type { JSONValue } from "../../../util/type-guard/json.js";

describe("SNS filter policy cidr and wildcard matching", () => {
  function matches(condition: JSONValue, value: string): boolean {
    return simSnsFilterMatchesAttributes(
      { key: [condition] },
      { key: simSnsStringAttribute(value) },
    );
  }

  it("matches an address inside a cidr range", () => {
    // Given a policy naming a range.
    const condition = { cidr: "10.0.0.0/24" };

    // When messages carry an address inside it, one outside it, and text that
    // is no address.
    // Then only the first matches.
    assertTrue(matches(condition, "10.0.0.255"));
    assertFalse(matches(condition, "10.0.1.0"));
    assertFalse(matches(condition, "example.com"));
    assertTrue(matches({ cidr: "2001:db8::/32" }, "2001:db8::1"));
  });

  it("matches a wildcard anywhere in the value", () => {
    // Given patterns with wildcards at the start, in the middle and at the end.
    // When values are tested against them, then each `*` stands for any run of
    // characters, including none.
    assertTrue(matches({ wildcard: "*ball" }, "baseball"));
    assertTrue(matches({ wildcard: "order-*-eu" }, "order-1-eu"));
    assertTrue(matches({ wildcard: "order-*" }, "order-"));
    assertTrue(matches({ wildcard: "a*b*c" }, "a1b2c"));
    assertTrue(matches({ wildcard: "order" }, "order"));
    assertFalse(matches({ wildcard: "order" }, "orders"));
    assertFalse(matches({ wildcard: "*ball" }, "balloon"));
    assertFalse(matches({ wildcard: "a*b*c" }, "ac"));
    assertFalse(matches({ wildcard: "order-*" }, "refund-1"));
  });

  it("keeps the ends of a wildcard from sharing characters", () => {
    // Given a pattern whose start and end would overlap in a short value.
    // When the value is tested, then it does not match.
    assertFalse(matches({ wildcard: "aba*aba" }, "aba"));
    assertTrue(matches({ wildcard: "aba*aba" }, "abaaba"));
  });

  it("excludes on a wildcard", () => {
    // Given an anything-but holding a wildcard.
    const condition = { "anything-but": { wildcard: "*-test" } };

    // When values are tested, then the ones the wildcard matches are excluded.
    assertFalse(matches(condition, "order-test"));
    assertTrue(matches(condition, "order-1"));
  });

  it("matches no wildcard against a value that is not text", () => {
    // Given a policy over the message body.
    const policy = { total: [{ wildcard: "*" }] };

    // When the body holds a number at the key, then it does not match.
    assertFalse(simSnsFilterMatchesBody(policy, '{"total":5}'));
    assertTrue(simSnsFilterMatchesBody(policy, '{"total":"5"}'));
  });
});
