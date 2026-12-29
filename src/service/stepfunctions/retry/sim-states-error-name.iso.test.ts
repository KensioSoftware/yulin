import { assertFalse, assertTrue } from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { simStatesErrorMatches } from "./sim-states-error-name.js";

describe("Which errors a Retry or Catch entry matches", () => {
  it("matches any task failure with States.TaskFailed", () => {
    // Given errors a handler and a service raised under names of their own.
    // When an entry names States.TaskFailed, it matches both.
    for (const error of [
      faker.word.noun(),
      "DynamoDb.ConditionalCheckFailedException",
      "States.TaskFailed",
    ]) {
      assertTrue(simStatesErrorMatches(["States.TaskFailed"], error));
    }
  });

  it("leaves a timeout to an entry that names it", () => {
    // Given a task that ran out of time.
    // When each entry is asked, States.TaskFailed passes over it.
    assertFalse(simStatesErrorMatches(["States.TaskFailed"], "States.Timeout"));
    assertTrue(simStatesErrorMatches(["States.Timeout"], "States.Timeout"));
    assertTrue(simStatesErrorMatches(["States.ALL"], "States.Timeout"));
  });

  it("matches an output over the size limit by name alone", () => {
    // Given a state whose output was too large.
    // When each entry is asked, neither wildcard covers it.
    const error = "States.DataLimitExceeded";

    assertFalse(simStatesErrorMatches(["States.ALL"], error));
    assertFalse(simStatesErrorMatches(["States.TaskFailed"], error));
    assertTrue(simStatesErrorMatches([error], error));
  });

  it("matches States.Runtime with nothing", () => {
    // Given a state that could not run on its data.
    // When any entry is asked, it passes over the error.
    for (const named of ["States.ALL", "States.TaskFailed", "States.Runtime"]) {
      assertFalse(simStatesErrorMatches([named], "States.Runtime"));
    }
  });
});
