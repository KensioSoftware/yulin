import { faker } from "@faker-js/faker/locale/en";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type { SimEventTargetInputSource } from "./sim-event-input-transformer.js";
import {
  simEventTargetInput,
  type SimEventTargetInputProperties,
} from "./sim-event-target-input.js";

describe("What a rule's target receives", () => {
  const orderId = faker.string.uuid();
  const source: SimEventTargetInputSource = {
    envelope: {
      version: "0",
      id: faker.string.uuid(),
      "detail-type": "OrderPlaced",
      source: "orders.service",
      account: "888888888888",
      time: "2026-08-01T09:00:00Z",
      region: "us-east-1",
      resources: [],
      detail: {
        orderId,
        total: 30,
        note: 'say "hi"',
        address: { city: "Hull" },
      },
    },
    ruleArn: "arn:aws:events:us-east-1:888888888888:rule/orders",
    ruleName: "orders",
    receivedAt: new Date("2026-08-01T09:00:01Z"),
  };

  /** The text a target with the given input settings receives. */
  function received(target: SimEventTargetInputProperties): string {
    return simEventTargetInput(target)(source);
  }

  /** What a transformer with these paths and this template sends. */
  function transformed(
    InputTemplate: string,
    InputPathsMap?: Record<string, string>,
  ): string {
    return received({ InputTransformer: { InputTemplate, InputPathsMap } });
  }

  /** What an input that could never be sent is refused with. */
  function refusal(target: SimEventTargetInputProperties): string {
    const error = assertThrowsError(() => simEventTargetInput(target));

    assertInstanceOf(error, SimEventBridgeValidationException);

    return error.message;
  }

  it("sends the part of the event an InputPath names", () => {
    // Given a path to an object, a path to a string and a path to nothing.
    // Then each arrives as JSON, and nothing arrives as null.
    assertIdentical(
      received({ InputPath: "$.detail.address" }),
      '{"city":"Hull"}',
    );
    assertIdentical(
      received({ InputPath: "$.detail.orderId" }),
      JSON.stringify(orderId),
    );
    assertIdentical(received({ InputPath: "$.detail.coupon" }), "null");
  });

  it("writes a variable outside quotes as JSON", () => {
    // Given a template placing a string, a number and an object as values.
    const text = transformed('{"id": <id>, "total": <total>, "to": <to>}', {
      id: "$.detail.orderId",
      total: "$.detail.total",
      to: "$.detail.address",
    });

    // Then each is written as the JSON it was.
    assertIdentical(
      text,
      `{"id": "${orderId}", "total": 30, "to": {"city":"Hull"}}`,
    );
  });

  it("writes a variable inside quotes as bare text", () => {
    // Given a template of one sentence holding a string and an object.
    const text = transformed(
      String.raw`"Order <id> goes to <to>, \"<note>\""`,
      {
        id: "$.detail.orderId",
        to: "$.detail.address",
        note: "$.detail.note",
      },
    );

    // Then neither carries quotes of its own, and nothing is escaped.
    assertIdentical(
      text,
      String.raw`"Order ${orderId} goes to {city:Hull}, \"say "hi"\""`,
    );
  });

  it("leaves nothing where a variable's path found nothing", () => {
    // Given a variable reading a field the event does not have, and a name in
    // angle brackets that is no variable.
    const text = transformed('{"coupon": <coupon>, "other": <other>}', {
      coupon: "$.detail.coupon",
    });

    // Then the one goes and the other stays.
    assertIdentical(text, '{"coupon": , "other": <other>}');
  });

  it("fills in the variables EventBridge defines itself", () => {
    // Given a template using each reserved variable.
    const text = transformed(
      '{"rule": <aws.events.rule-name>, "arn": <aws.events.rule-arn>, ' +
        '"at": <aws.events.event.ingestion-time>, ' +
        '"event": <aws.events.event>, "whole": <aws.events.event.json>}',
    );

    // Then the rule, the arrival time and the event are in it, and the event
    // comes without its detail where the variable leaves the detail out.
    const { detail: _detail, ...withoutDetail } = source.envelope;

    assertObjectEquals(JSON.parse(text) as object, {
      rule: "orders",
      arn: source.ruleArn,
      at: "2026-08-01T09:00:01.000Z",
      event: withoutDetail,
      whole: source.envelope,
    });
  });

  it("refuses a target naming two inputs", () => {
    // Given both a fixed input and a path.
    // Then the target is refused, since it can send only one of them.
    assertStringIncludes(
      refusal({ Input: "{}", InputPath: "$.detail" }),
      "only one of",
    );
  });

  it("refuses a transformer EventBridge would not take", () => {
    // Given a missing template, a template over the limit, a reserved name,
    // too many variables, and paths that are not a map of strings.
    const manyPaths = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`v${String(index)}`, "$.id"]),
    );
    const cases: readonly (readonly [object, string])[] = [
      [{}, "InputTemplate is required"],
      [{ InputTemplate: "x".repeat(8193) }, "at most 8192"],
      [
        { InputTemplate: "a", InputPathsMap: { "AWS.events": "$.id" } },
        "reserved",
      ],
      [{ InputTemplate: "a", InputPathsMap: manyPaths }, "at most 100"],
      [{ InputTemplate: "a", InputPathsMap: { id: 3 } }, "a JSON path"],
      [
        { InputTemplate: "a", InputPathsMap: { id: "$".padEnd(257, "x") } },
        "at most 256",
      ],
      [
        { InputTemplate: "a", InputPathsMap: { "order.id": "$.id" } },
        "the variable name order.id",
      ],
      [{ InputTemplate: "a", InputPathsMap: "$.id" }, "an object of names"],
    ];

    // Then each is refused where it was written.
    for (const [InputTransformer, reason] of cases) {
      assertStringIncludes(refusal({ InputTransformer }), reason);
    }
  });

  it("refuses an InputPath over the length EventBridge takes", () => {
    // Given paths of 256 and 257 characters.
    const longest = "$.detail.".padEnd(256, "x");

    // Then the longer one is refused where it was written.
    assertIdentical(received({ InputPath: longest }), "null");
    assertStringIncludes(refusal({ InputPath: `${longest}x` }), "at most 256");
  });
});
