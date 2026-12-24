import { TestEventPatternCommand } from "@aws-sdk/client-eventbridge";
import { assertFalse, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";

describe("EventBridge event pattern wildcard, cidr and nested anything-but", () => {
  /**
   * Whether one condition matches an event whose detail carries the value.
   */
  async function matches(condition: object, value: unknown): Promise<boolean> {
    const output = await new SimAws().eventBridge().testEventPattern(
      new TestEventPatternCommand({
        EventPattern: JSON.stringify({ detail: { field: [condition] } }),
        Event: JSON.stringify({
          id: "0f2c9d6e-0000-4000-8000-000000000000",
          "detail-type": "FileStored",
          source: "files.service",
          account: "888888888888",
          time: "2026-07-26T09:00:00Z",
          region: "us-east-1",
          resources: [],
          detail: { field: value },
        }),
      }),
    );

    return output.Result === true;
  }

  it("matches any run of characters where a wildcard has an asterisk", async () => {
    // Given a wildcard with an asterisk between two literals.
    const condition = { wildcard: "uploads/*.png" };

    // Then it matches across slashes, and matches an empty run.
    assertTrue(await matches(condition, "uploads/2026/cat.png"));
    assertTrue(await matches(condition, "uploads/.png"));

    // And both ends have to be there.
    assertFalse(await matches(condition, "archive/uploads/cat.png"));
    assertFalse(await matches(condition, "uploads/cat.png.tmp"));
  });

  it("matches several asterisks in order", async () => {
    // Given a wildcard naming two folders, with asterisks at both ends.
    const condition = { wildcard: "*/in/*/out/*" };

    // Then the folders have to appear in that order.
    assertTrue(await matches(condition, "a/in/b/out/c"));
    assertFalse(await matches(condition, "a/out/b/in/c"));
    assertFalse(await matches(condition, "a/in/b/c"));
  });

  it("does not let two literals of a wildcard share the same characters", async () => {
    // Given a wildcard whose start and end overlap in the value.
    // Then the value is too short to hold both.
    assertFalse(await matches({ wildcard: "aba*aba" }, "ababa"));
    assertTrue(await matches({ wildcard: "aba*aba" }, "abaaba"));
  });

  it("compares a wildcard with no asterisk exactly", async () => {
    assertTrue(await matches({ wildcard: "cat.png" }, "cat.png"));
    assertFalse(await matches({ wildcard: "cat.png" }, "cat.png.tmp"));
  });

  it("reads an escaped asterisk and an escaped backslash as themselves", async () => {
    // Given a wildcard with both escapes and one real asterisk.
    const condition = { wildcard: String.raw`\*\\*` };

    // Then only the unescaped asterisk stands for other characters.
    assertTrue(await matches(condition, String.raw`*\cat`));
    assertFalse(await matches(condition, String.raw`x\cat`));
  });

  it("matches a wildcard against strings only", async () => {
    assertFalse(await matches({ wildcard: "42*" }, 4200));
  });

  it("matches an IPv4 address inside a range", async () => {
    // Given a range of 256 addresses.
    const condition = { cidr: "10.0.0.0/24" };

    // Then its first and last addresses match, and the next one does not.
    assertTrue(await matches(condition, "10.0.0.0"));
    assertTrue(await matches(condition, "10.0.0.255"));
    assertFalse(await matches(condition, "10.0.1.0"));
  });

  it("matches an IPv6 address inside a range, however it is written", async () => {
    const condition = { cidr: "2001:db8::/32" };

    assertTrue(await matches(condition, "2001:db8:0:0:0:0:0:1"));
    assertTrue(await matches(condition, "2001:DB8::1"));
    assertFalse(await matches(condition, "2001:db9::1"));
  });

  it("matches no address of the other family, and nothing that is not an address", async () => {
    assertFalse(await matches({ cidr: "::/0" }, "10.0.0.1"));
    assertFalse(await matches({ cidr: "0.0.0.0/0" }, "::1"));
    assertFalse(await matches({ cidr: "0.0.0.0/0" }, "orders"));
    assertFalse(await matches({ cidr: "0.0.0.0/0" }, 10));
  });

  it("excludes what an operator nested in anything-but matches", async () => {
    // Given each nested operator, excluding one shape of value.
    const conditions = [
      { "anything-but": { prefix: "init" } },
      { "anything-but": { suffix: "izing" } },
      { "anything-but": { "equals-ignore-case": "INITIALIZING" } },
      { "anything-but": { wildcard: "in*al*" } },
    ];

    for (const condition of conditions) {
      // Then the excluded shape does not match, and another value does.
      // oxlint-disable-next-line no-await-in-loop
      assertFalse(await matches(condition, "initializing"));
      // oxlint-disable-next-line no-await-in-loop
      assertTrue(await matches(condition, "running"));
    }
  });

  it("excludes every member of a list nested in anything-but", async () => {
    const condition = { "anything-but": { suffix: [".tmp", ".part"] } };

    assertFalse(await matches(condition, "cat.tmp"));
    assertFalse(await matches(condition, "cat.part"));
    assertTrue(await matches(condition, "cat.png"));
  });
});
