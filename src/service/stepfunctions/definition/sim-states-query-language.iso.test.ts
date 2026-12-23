import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { JSONObject } from "../../../util/type-guard/json.js";
import { parseSimStatesDefinition } from "./sim-states-definition-parse.js";

describe("The query language of a Step Functions definition", () => {
  /**
   * Read a definition of one state, and answer with why it was refused.
   */
  function refusalFor(state: JSONObject, fields: JSONObject = {}): Error {
    return assertThrowsError(() =>
      parseSimStatesDefinition(
        JSON.stringify({
          ...fields,
          StartAt: "Check",
          States: { Check: { Type: "Pass", End: true, ...state } },
        }),
      ),
    );
  }

  it("reads a definition that names JSONPath", () => {
    // Given a state machine and a state both naming the default.
    // When the definition is read.
    const definition = parseSimStatesDefinition(
      JSON.stringify({
        QueryLanguage: "JSONPath",
        StartAt: "Check",
        States: {
          Check: { Type: "Pass", QueryLanguage: "JSONPath", End: true },
        },
      }),
    );

    // Then it is a good one.
    assertIdentical(definition.StartAt, "Check");
  });

  it("refuses JSONata by name", () => {
    // Given JSONata asked for by the state machine, and by one state.
    const machine = refusalFor({}, { QueryLanguage: "JSONata" });
    const state = refusalFor({
      QueryLanguage: "JSONata",
      Output: "{% $states.input %}",
    });

    // When each is read, the refusal says the definition is ahead of the
    // simulator.
    assertIdentical(machine.name, "SimStatesUnsimulatedInput");
    assertStringIncludes(machine.message, "JSONata");
    assertIdentical(state.name, "SimStatesUnsimulatedInput");
    assertStringIncludes(state.message, "The state Check");
  });

  it("refuses a query language that does not exist", () => {
    // Given a definition written in another language.
    // When it is read.
    const error = refusalFor({}, { QueryLanguage: "JMESPath" });

    // Then it is one AWS would refuse too.
    assertIdentical(error.name, "InvalidDefinition");
    assertStringIncludes(error.message, "JMESPath");
  });

  it("refuses a JSONata field in a state reading JSONPath", () => {
    // Given a state that left its QueryLanguage out.
    // When it is read.
    const error = refusalFor({ Output: "{% $states.input %}" });

    // Then the refusal names the field.
    assertIdentical(error.name, "InvalidDefinition");
    assertStringIncludes(error.message, "Output");
  });

  it.each<[string, JSONObject]>([
    ["a state", { Assign: { "student.$": "$.student" } }],
    [
      "a catcher",
      {
        Type: "Task",
        Resource: "arn:aws:states:::lambda:invoke",
        Parameters: { FunctionName: "check-enrolment" },
        Catch: [
          {
            ErrorEquals: ["States.ALL"],
            Next: "Check",
            Assign: { failed: true },
          },
        ],
      },
    ],
    [
      "a Choice rule",
      {
        Type: "Choice",
        Choices: [
          {
            Variable: "$.student",
            IsPresent: true,
            Next: "Check",
            Assign: { found: true },
          },
        ],
      },
    ],
  ])("refuses variables assigned by %s", (_where, state) => {
    // Given a definition that assigns a workflow variable.
    // When it is read.
    const error = refusalFor(state);

    // Then the refusal says which state does.
    assertIdentical(error.name, "SimStatesUnsimulatedInput");
    assertStringIncludes(error.message, "The state Check carries Assign");
  });
});
