import {
  assertIdentical,
  assertNumberBetween,
  assertSetSize,
  assertStringMatches,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { JSONValue } from "../../../util/type-guard/json.js";
import { evaluateSimStatesIntrinsic } from "./sim-states-intrinsic.js";

describe("Step Functions intrinsic functions that make values up", () => {
  function run(expression: string): JSONValue {
    return evaluateSimStatesIntrinsic(expression, {});
  }

  it("answers with a version 4 UUID, new each time", () => {
    // Given two calls.
    // When both run.
    const first = run("States.UUID()");
    const second = run("States.UUID()");

    // Then each is a UUID of its own.
    assertStringMatches(
      JSON.stringify(first),
      /^"[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}"$/,
    );
    assertSetSize(new Set([first, second]), 2);
  });

  it.each([
    ["States.MathRandom(4, 5)", 4, 5],
    ["States.MathRandom(4, 5, 7)", 4, 5],
    ["States.MathRandom(-3, -2)", -3, -2],
    ["States.MathRandom(-3, -2, 7)", -3, -2],
    ["States.MathRandom(-10, 10)", -10, 10],
    ["States.MathRandom(-10, 10, 7)", -10, 10],
  ])("draws an integer from the range of %s", (expression, start, end) => {
    // Given a range whose end is left out.
    // When a number is drawn from it.
    const drawn = Number(run(expression));

    // Then it is an integer inside the range.
    assertNumberBetween(drawn, start, end - 1);
    assertIdentical(drawn, Math.trunc(drawn));
  });

  it("draws the same random number from the same seed", () => {
    // Given two calls sharing a seed.
    // When both run.
    // Then they agree.
    assertIdentical(
      run("States.MathRandom(1, 1000000, 42)"),
      run("States.MathRandom(1, 1000000, 42)"),
    );
  });
});
