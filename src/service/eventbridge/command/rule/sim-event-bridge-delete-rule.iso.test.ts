import {
  DeleteRuleCommand,
  PutRuleCommand,
  PutTargetsCommand,
  RemoveTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import {
  assertArrayLength,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";

describe("EventBridge DeleteRule", () => {
  it("keeps a rule that has targets until they are removed", async () => {
    // Given a rule with a target.
    const eventBridge = new SimAws().eventBridge();

    await eventBridge.putRule(
      new PutRuleCommand({
        Name: "orders",
        EventPattern: JSON.stringify({ source: ["orders.service"] }),
      }),
    );
    await eventBridge.putTargets(
      new PutTargetsCommand({
        Rule: "orders",
        Targets: [
          { Id: "main", Arn: "arn:aws:sqs:us-east-1:888888888888:orders" },
        ],
      }),
    );

    // When it is deleted, with and without Force.
    for (const Force of [false, true]) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await assertThrowsErrorAsync(async () =>
        eventBridge.deleteRule(
          new DeleteRuleCommand({ Name: "orders", Force }),
        ),
      );

      // Then it is refused, and the rule still has its target.
      assertInstanceOf(error, SimEventBridgeValidationException);
      assertStringIncludes(error.message, "has targets");
      assertArrayLength(eventBridge.ruleTargets("orders"), 1);
    }

    // When the target is removed first.
    await eventBridge.removeTargets(
      new RemoveTargetsCommand({ Rule: "orders", Ids: ["main"] }),
    );
    await eventBridge.deleteRule(new DeleteRuleCommand({ Name: "orders" }));

    // Then the rule is gone.
    assertUndefined(eventBridge.findRule("orders"));
  });
});
