import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import type { JSONObject } from "../../util/type-guard/json.js";
import { SimAws } from "../aws/sim-aws.js";
import type { SimDescribeExecutionCommandOutput } from "./command/execution/execution.command.js";
import { parseSimStatesDefinition } from "./definition/sim-states-definition-parse.js";

describe("Simulated Step Functions Fail states", () => {
  /**
   * Run a workflow of one Fail state and read back how it ended.
   */
  async function runFail(
    fields: JSONObject,
    input: JSONObject = {},
  ): Promise<SimDescribeExecutionCommandOutput> {
    const simAws = new SimAws();
    const executionArn = await statesExecutionFactory.make(
      { state: { Type: "Fail", ...fields }, input: JSON.stringify(input) },
      simAws,
    );

    return await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });
  }

  /**
   * Read a Fail state and answer with why it was refused.
   */
  function refusalFor(fields: JSONObject): string {
    return assertThrowsError(() =>
      parseSimStatesDefinition(
        JSON.stringify({
          StartAt: "Stop",
          States: { Stop: { Type: "Fail", ...fields } },
        }),
      ),
    ).message;
  }

  it("reads its error and cause out of the input", async () => {
    // Given a Fail state re-raising an error an earlier state caught.
    const error = { Error: faker.word.noun(), Cause: faker.lorem.sentence() };

    // When an execution reaches it.
    const described = await runFail(
      { ErrorPath: "$.error.Error", CausePath: "$.error.Cause" },
      { error },
    );

    // Then the execution failed with that error.
    assertIdentical(described.status, "FAILED");
    assertIdentical(described.error, error.Error);
    assertIdentical(described.cause, error.Cause);
  });

  it("builds its cause with an intrinsic function", async () => {
    // Given a Fail state formatting a message out of the input.
    const student = faker.person.firstName();

    // When an execution reaches it.
    const described = await runFail(
      {
        Error: "NotEligible",
        CausePath: "States.Format('{} has no place', $.student)",
      },
      { student },
    );

    // Then the cause is what the intrinsic answered.
    assertIdentical(described.error, "NotEligible");
    assertIdentical(described.cause, `${student} has no place`);
  });

  it("fails with States.Runtime where a path selects no string", async () => {
    // Given a path reading a number.
    // When an execution reaches the state.
    const described = await runFail({ ErrorPath: "$.code" }, { code: 404 });

    // Then the state could not run on the data it was given.
    assertIdentical(described.error, "States.Runtime");
    assertStringIncludes(described.cause ?? "", "ErrorPath");
  });

  it("fails with States.Runtime where a path selects nothing", async () => {
    // Given a path reading a field the input leaves out.
    // When an execution reaches the state.
    const described = await runFail({ CausePath: "$.error.Cause" });

    // Then the state could not run on the data it was given.
    assertIdentical(described.error, "States.Runtime");
    assertStringIncludes(described.cause ?? "", "CausePath");
  });

  it("refuses a malformed path as an invalid definition", () => {
    // Given a Fail state whose path is not a Reference Path.
    // When the definition is read.
    const error = assertThrowsError(() =>
      parseSimStatesDefinition(
        JSON.stringify({
          StartAt: "Stop",
          States: { Stop: { Type: "Fail", ErrorPath: "$.a[*]" } },
        }),
      ),
    );

    // Then the refusal has the name AWS gives it, and says where the path is.
    assertIdentical(error.name, "InvalidDefinition");
    assertStringIncludes(error.message, "The Fail state Stop, ErrorPath");
  });

  it("refuses a field it cannot read when the definition is read", () => {
    // Given Fail states written wrongly in four ways.
    // When each is read, each says what is wrong with it.
    assertStringIncludes(
      refusalFor({ Error: "NotEligible", ErrorPath: "$.error" }),
      "carries both Error and ErrorPath",
    );
    assertStringIncludes(refusalFor({ Cause: 404 }), "Cause that is not a");
    assertStringIncludes(
      refusalFor({ CausePath: 404 }),
      "neither a Reference Path nor an intrinsic",
    );
    assertStringIncludes(refusalFor({ ErrorPath: "$.a[*]" }), "$.a[*]");
    assertStringIncludes(
      refusalFor({ CausePath: "States.Format" }),
      "not an intrinsic function call",
    );
  });
});
