import type { Target } from "@aws-sdk/client-eventbridge";
import { assertInstanceOf, assertStringIncludes } from "@kensio/smartass";
import { describe, it } from "vitest";

import { refusedTargets } from "../../../../../test/eventbridge/refused-targets.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";

describe("EventBridge log group target validation", () => {
  const roleArn = "arn:aws:iam::888888888888:role/EventsRole";

  it("refuses what a log group target does not take", async () => {
    // Given a role, a fixed input and a template with no message in it.
    const Arn =
      "arn:aws:logs:us-east-1:888888888888:log-group:/aws/events/orders";
    const targets: readonly (readonly [Partial<Target>, string])[] = [
      [{ RoleArn: roleArn }, "RoleArn is not supported"],
      [{ Input: "{}" }, "Input and InputPath are not supported"],
      [
        { InputTransformer: { InputTemplate: '{"at": 1}' } },
        "the InputTemplate of a log group target",
      ],
    ];

    for (const [properties, reason] of targets) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await refusedTargets([{ Id: "t", Arn, ...properties }]);

      // Then each is refused, saying which part of it.
      assertInstanceOf(error, SimEventBridgeValidationException);
      assertStringIncludes(error.message, reason);
    }
  });
});
