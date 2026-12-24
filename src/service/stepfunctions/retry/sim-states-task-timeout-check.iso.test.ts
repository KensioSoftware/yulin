import { assertStringIncludes, assertThrowsError } from "@kensio/smartass";
import { describe, it } from "vitest";

import { parseSimStatesDefinition } from "../definition/sim-states-definition-parse.js";

describe("Step Functions Task state timeout refusals", () => {
  it("refuses a timeout it cannot read, naming the field", () => {
    // Given timeouts written in ways Amazon States Language does not allow.
    // When each is read, each names the field.
    for (const [timeouts, message] of [
      [{ TimeoutSeconds: 0 }, "has a TimeoutSeconds of 0"],
      [{ HeartbeatSeconds: 1.5 }, "has a HeartbeatSeconds of 1.5"],
      [{ TimeoutSecondsPath: 30 }, "has a TimeoutSecondsPath that is not"],
      [
        { TimeoutSeconds: 30, TimeoutSecondsPath: "$.allowed" },
        "carries both TimeoutSeconds and TimeoutSecondsPath",
      ],
      [
        { TimeoutSeconds: 30, HeartbeatSeconds: 30 },
        "has to be smaller than the timeout of 30",
      ],
    ] as const) {
      const refusal = assertThrowsError(() =>
        parseSimStatesDefinition(
          JSON.stringify({
            StartAt: "Check",
            States: {
              Check: {
                Type: "Task",
                Resource: "arn:aws:states:::lambda:invoke",
                Parameters: { FunctionName: "check-enrolment" },
                ...timeouts,
                End: true,
              },
            },
          }),
        ),
      ).message;

      assertStringIncludes(refusal, message);
    }
  });
});
