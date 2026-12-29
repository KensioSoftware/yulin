import { TestEventPatternCommand } from "@aws-sdk/client-eventbridge";
import { assertFalse, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";

describe("EventBridge event patterns over lists of objects", () => {
  /**
   * Whether a pattern for an event's detail matches one.
   */
  async function matches(detail: object, pattern: object): Promise<boolean> {
    const output = await new SimAws().eventBridge().testEventPattern(
      new TestEventPatternCommand({
        EventPattern: JSON.stringify({ detail: pattern }),
        Event: JSON.stringify({ source: "orders.service", detail }),
      }),
    );

    return output.Result === true;
  }

  /**
   * Findings in the shape Security Hub sends them.
   */
  const securityHub = {
    findings: [
      { Severity: { Label: "LOW" }, Workflow: { Status: "NEW" } },
      { Severity: { Label: "HIGH" }, Workflow: { Status: "RESOLVED" } },
    ],
  };

  it("matches when any object in the list does", async () => {
    // Given a list where the second finding is the one asked for.
    // Then it matches, and a label no finding has does not.
    assertTrue(
      await matches(securityHub, {
        findings: { Severity: { Label: ["HIGH"] } },
      }),
    );
    assertFalse(
      await matches(securityHub, {
        findings: { Severity: { Label: ["CRITICAL"] } },
      }),
    );
  });

  it("wants one object to satisfy every condition", async () => {
    // Given two conditions the same finding meets.
    assertTrue(
      await matches(securityHub, {
        findings: {
          Severity: { Label: ["HIGH"] },
          Workflow: { Status: ["RESOLVED"] },
        },
      }),
    );

    // And two that are only met by different findings.
    assertFalse(
      await matches(securityHub, {
        findings: {
          Severity: { Label: ["HIGH"] },
          Workflow: { Status: ["NEW"] },
        },
      }),
    );
  });

  it("tries every object that satisfies an earlier condition", async () => {
    // Given two severe findings, where only the second is resolved.
    const detail = {
      findings: [
        { Severity: { Label: "HIGH" }, Workflow: { Status: "NEW" } },
        { Severity: { Label: "HIGH" }, Workflow: { Status: "RESOLVED" } },
      ],
    };

    // Then the pattern matches in the second one.
    assertTrue(
      await matches(detail, {
        findings: {
          Severity: { Label: ["HIGH"] },
          Workflow: { Status: ["RESOLVED"] },
        },
      }),
    );
  });

  it("wants one object to satisfy an $or and the key beside it", async () => {
    // Given an $or reaching into the same list as the key next to it.
    const severe = {
      $or: [
        { findings: { Severity: { Label: ["HIGH"] } } },
        { findings: { Severity: { Label: ["CRITICAL"] } } },
      ],
    };

    // Then the finding the $or picks has to have the status as well.
    assertTrue(
      await matches(securityHub, {
        ...severe,
        findings: { Workflow: { Status: ["RESOLVED"] } },
      }),
    );
    assertFalse(
      await matches(securityHub, {
        ...severe,
        findings: { Workflow: { Status: ["NEW"] } },
      }),
    );
  });

  it("compares only values the objects carry", async () => {
    // Given ECS containers, one of which has no exit code.
    const pattern = { containers: { exitCode: [{ "anything-but": 0 }] } };

    // Then a failed container matches, and a missing exit code does not.
    assertTrue(
      await matches(
        { containers: [{ exitCode: 0 }, { exitCode: 1 }] },
        pattern,
      ),
    );
    assertFalse(
      await matches({ containers: [{ exitCode: 0 }, { name: "a" }] }, pattern),
    );
  });

  it("keeps lists inside different objects apart", async () => {
    // Given two orders, each with lines of its own.
    const orders = {
      orders: [
        { id: "order-1", lines: [{ sku: "a", count: 1 }] },
        {
          id: "order-2",
          lines: [
            { sku: "b", count: 2 },
            { sku: "c", count: 3 },
          ],
        },
      ],
    };

    // Then the conditions have to meet in one line of one order.
    assertTrue(
      await matches(orders, {
        orders: { id: ["order-2"], lines: { sku: ["c"], count: [3] } },
      }),
    );
    assertFalse(
      await matches(orders, {
        orders: { id: ["order-1"], lines: { sku: ["c"] } },
      }),
    );
    assertFalse(
      await matches(orders, {
        orders: { lines: { sku: ["b"], count: [3] } },
      }),
    );
  });

  it("lets separate lists match in different positions", async () => {
    // Given two lists that match at different indexes.
    const detail = {
      left: [{ id: 1 }, { id: 2 }],
      right: [{ id: 3 }, { id: 4 }],
    };

    assertTrue(
      await matches(detail, { left: { id: [2] }, right: { id: [3] } }),
    );
  });

  it("rejects an event with many separate lists without trying every pairing", async () => {
    // Given ten lists of ten objects that all match, so that there are ten
    // billion ways to pick one object from each.
    const names = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const items = Array.from({ length: 10 }, () => ({ id: 1 }));
    const detail = {
      ...Object.fromEntries(names.map((name) => [name, items])),
      z: 0,
    };
    const lists = Object.fromEntries(names.map((name) => [name, { id: [1] }]));

    // Then the last field alone decides the answer.
    assertFalse(await matches(detail, { ...lists, z: [1] }));
    assertTrue(await matches(detail, { ...lists, z: [0] }));
  });

  it("passes over a field the pattern does not mention, however deep", async () => {
    // Given an event with an unrelated field nested deeper than the call stack.
    const depth = 20_000;
    const deep = `${'{"a":'.repeat(depth)}1${"}".repeat(depth)}`;

    // When a pattern asks about the field beside it.
    const output = await new SimAws().eventBridge().testEventPattern(
      new TestEventPatternCommand({
        EventPattern: JSON.stringify({ detail: { id: [1] } }),
        Event: `{"source":"orders.service","detail":{"id":1,"deep":${deep}}}`,
      }),
    );

    // Then the event matches on that field.
    assertTrue(output.Result === true);
  });

  it("reads lists nested directly inside lists", async () => {
    const detail = { rows: [[{ sku: "a" }], [{ sku: "b" }]], grid: [[1], [2]] };

    assertTrue(await matches(detail, { rows: { sku: ["b"] }, grid: [2] }));
    assertFalse(await matches(detail, { rows: { sku: ["c"] } }));
  });

  it("asks a list for an absent field after an earlier key picks an object", async () => {
    // Given one object with a note and one without.
    const items = { items: [{ id: 1, note: "gift" }, { id: 2 }] };

    // Then the object that `id` picked is the one asked about its note, since
    // `id` sorts before `note`.
    assertTrue(
      await matches(items, { items: { id: [2], note: [{ exists: false }] } }),
    );
    assertFalse(
      await matches(items, { items: { id: [1], note: [{ exists: false }] } }),
    );
  });

  it("asks the whole list for an absent field when no earlier key picks an object", async () => {
    // Given a field that one of the objects has.
    const items = { items: [{ id: 1, gift: true }, { id: 2 }] };

    // Then the list has the field, even with a later key that would pick the
    // object without it.
    assertFalse(await matches(items, { items: { gift: [{ exists: false }] } }));
    assertFalse(
      await matches(items, { items: { gift: [{ exists: false }], id: [2] } }),
    );
    assertTrue(await matches(items, { items: { gift: [{ exists: true }] } }));

    // And a field none of them has is absent.
    assertTrue(await matches(items, { items: { note: [{ exists: false }] } }));
  });

  it("does not take an object for a value", async () => {
    // Given a field holding an object, which is an intermediate node.
    const person = { address: { city: "Leeds" } };

    // Then exists reads it as absent, and no value condition holds for it.
    assertFalse(await matches(person, { address: [{ exists: true }] }));
    assertTrue(await matches(person, { address: [{ exists: false }] }));
    assertFalse(await matches(person, { address: [{ "anything-but": "a" }] }));
  });

  it("reads a field as absent when the object around it is absent", async () => {
    // Given events with no company, or an empty list of them.
    const pattern = { company: { name: [{ exists: false }] } };

    assertTrue(await matches({ id: 1 }, pattern));
    assertTrue(await matches({ company: [] }, pattern));
    assertFalse(await matches({ company: { name: "Kensio" } }, pattern));
  });
});
