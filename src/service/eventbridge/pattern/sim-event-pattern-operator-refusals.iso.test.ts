import { PutRuleCommand } from "@aws-sdk/client-eventbridge";
import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { SimEventBridgeInvalidEventPatternException } from "../error/sim-event-bridge.error.js";

/**
 * Try to create a rule with a pattern, and answer with what it was refused
 * with.
 */
async function refusedPattern(pattern: unknown): Promise<Error> {
  const simAws = new SimAws();

  return await assertThrowsErrorAsync(async () => {
    await simAws.eventBridge().putRule(
      new PutRuleCommand({
        Name: "watcher",
        EventPattern: JSON.stringify(pattern),
      }),
    );
  });
}

describe("EventBridge event pattern operator refusals", () => {
  it("refuses an operator EventBridge does not have, by name", async () => {
    // Given a pattern with the operator name mistyped.
    const error = await refusedPattern({ source: [{ wildcards: "orders.*" }] });

    // Then the message names what was written.
    assertInstanceOf(error, SimEventBridgeInvalidEventPatternException);
    assertStringIncludes(error.message, "wildcards is not an operator");
  });

  it("refuses a wildcard with two asterisks together", async () => {
    const error = await refusedPattern({ source: [{ wildcard: "orders.**" }] });

    assertInstanceOf(error, SimEventBridgeInvalidEventPatternException);
    assertStringIncludes(error.message, "consecutive wildcard characters");
  });

  it("refuses a wildcard escaping anything but an asterisk or a backslash", async () => {
    // Given one escape of an ordinary letter, and one with nothing after it.
    const letter = await refusedPattern({
      source: [{ wildcard: String.raw`orders\n*` }],
    });
    const dangling = await refusedPattern({
      source: [{ wildcard: "orders\\" }],
    });

    // Then both are refused as escapes EventBridge does not have.
    assertStringIncludes(letter.message, "invalid escape");
    assertStringIncludes(dangling.message, "invalid escape");
  });

  it("refuses a cidr that is not an address range", async () => {
    // Given an address with no prefix, a prefix too long for its family, and
    // text that is not an address.
    for (const cidr of ["10.0.0.0", "10.0.0.0/33", "::1/129", "orders/24"]) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await refusedPattern({ detail: { ip: [{ cidr }] } });

      // Then each is refused with the range it was written with.
      assertInstanceOf(error, SimEventBridgeInvalidEventPatternException);
      assertStringIncludes(error.message, JSON.stringify(cidr));
    }
  });

  it("refuses an anything-but excluding a value that is not a string or a number", async () => {
    const boolean = await refusedPattern({
      detail: { paid: [{ "anything-but": false }] },
    });
    const absent = await refusedPattern({
      detail: { paid: [{ "anything-but": [null] }] },
    });

    assertStringIncludes(boolean.message, "excludes strings or numbers");
    assertStringIncludes(absent.message, "excludes strings or numbers");
  });

  it("refuses an anything-but mixing strings and numbers", async () => {
    const error = await refusedPattern({
      detail: { state: [{ "anything-but": ["stopped", 5] }] },
    });

    assertInstanceOf(error, SimEventBridgeInvalidEventPatternException);
    assertStringIncludes(error.message, "mixes them");
  });

  it("refuses an operator that cannot be nested inside anything-but", async () => {
    // Given a numeric nested in anything-but, two operators at once, and a
    // prefix excluding a number.
    const numeric = await refusedPattern({
      detail: { total: [{ "anything-but": { numeric: [">", 5] } }] },
    });
    const two = await refusedPattern({
      detail: { state: [{ "anything-but": { prefix: "a", suffix: "b" } }] },
    });
    const number = await refusedPattern({
      detail: { state: [{ "anything-but": { prefix: 5 } }] },
    });

    // Then each is refused.
    assertStringIncludes(numeric.message, "one nested operator");
    assertStringIncludes(two.message, "one nested operator");
    assertStringIncludes(number.message, "anything-but with prefix");
  });

  it("refuses a nested anything-but excluding nothing", async () => {
    const error = await refusedPattern({
      detail: { state: [{ "anything-but": { prefix: [] } }] },
    });

    assertStringIncludes(error.message, "at least one value");
  });

  it("refuses an $or offering fewer than two pattern objects", async () => {
    // Given an $or with one alternative, and one offering a list of values.
    const single = await refusedPattern({
      $or: [{ source: ["orders.service"] }],
    });
    const values = await refusedPattern({
      $or: [{ source: ["orders.service"] }, ["us-east-1"]],
    });

    // Then both are refused as malformed.
    assertStringIncludes(single.message, "at least two pattern objects");
    assertStringIncludes(
      values.message,
      "each alternative is a pattern object",
    );
  });

  it("refuses an anything-but written as an object it does not know", async () => {
    // Given anything-but written with no operator inside it at all.
    const error = await refusedPattern({
      detail: { currency: [{ "anything-but": {} }] },
    });

    // Then it is refused as a nested form rather than read as excluding
    // nothing.
    assertInstanceOf(error, SimEventBridgeInvalidEventPatternException);
    assertStringIncludes(error.message, "nested operator");
  });
});
