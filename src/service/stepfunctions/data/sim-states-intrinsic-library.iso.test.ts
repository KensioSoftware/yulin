import {
  assertIdentical,
  assertSetSize,
  assertObjectEquals,
  assertStringIncludes,
  assertStringMatches,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { JSONValue } from "../../../util/type-guard/json.js";
import { evaluateSimStatesIntrinsic } from "./sim-states-intrinsic.js";

describe("The Step Functions intrinsic function library", () => {
  const document = {
    numbers: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    repeats: [1, 2, 2, { a: 1 }, { a: 1 }, null],
    first: { a: { a1: 1, a2: 2 }, b: 2 },
    second: { a: { a3: 1, a4: 2 }, c: 3 },
    long: "x".repeat(10_001),
  };

  function run(expression: string): JSONValue {
    return evaluateSimStatesIntrinsic(expression, document);
  }

  function refusalFor(expression: string): string {
    return assertThrowsError(() => run(expression)).message;
  }

  // The answers are the ones the AWS documentation gives, apart from the
  // digests. Those are the published test vectors for "abc".
  it.each<[string, JSONValue]>([
    ["States.ArrayPartition($.numbers, 4)", [[1, 2, 3, 4], [5, 6, 7, 8], [9]]],
    ["States.ArrayPartition($.numbers, 8.6)", [document.numbers]],
    ["States.ArrayContains($.numbers, 5)", true],
    ["States.ArrayContains($.numbers, '5')", false],
    ["States.ArrayContains($.repeats, $.repeats[3])", true],
    ["States.ArrayRange(1, 9, 2)", [1, 3, 5, 7, 9]],
    ["States.ArrayRange(3, 1, -1)", [3, 2, 1]],
    ["States.ArrayRange(3, 1, 1)", []],
    ["States.ArrayGetItem($.numbers, 5)", 6],
    ["States.ArrayGetItem($.repeats, 5)", null],
    ["States.ArrayUnique($.repeats)", [1, 2, { a: 1 }, null]],
    ["States.Base64Encode('Data to encode')", "RGF0YSB0byBlbmNvZGU="],
    ["States.Base64Decode('RGF0YSB0byBlbmNvZGU=')", "Data to encode"],
    ["States.Hash('abc', 'MD5')", "900150983cd24fb0d6963f7d28e17f72"],
    ["States.Hash('abc', 'SHA-1')", "a9993e364706816aba3e25717850c26c9cd0d89d"],
    [
      "States.Hash('abc', 'SHA-256')",
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    ],
    [
      "States.JsonMerge($.first, $.second, false)",
      { a: { a3: 1, a4: 2 }, b: 2, c: 3 },
    ],
    ["States.MathAdd(111, -1)", 110],
    ["States.MathAdd(1.6, 1)", 3],
    ["States.StringSplit('1,2,3,4,5', ',')", ["1", "2", "3", "4", "5"]],
    [
      "States.StringSplit('This.is+a,test=string', '.+,=')",
      ["This", "is", "a", "test", "string"],
    ],
  ])("answers %s", (expression, expected) => {
    // Given a call the AWS documentation describes.
    // When it runs.
    const answer = run(expression);

    // Then it answers as Step Functions does.
    assertObjectEquals({ answer }, { answer: expected });
  });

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

  it("answers with a random number from its range", () => {
    // Given a range holding one number, since its end is left out.
    // When a number is drawn from it, seeded and not.
    // Then it is that number.
    assertIdentical(run("States.MathRandom(4, 5)"), 4);
    assertIdentical(run("States.MathRandom(4, 5, 7)"), 4);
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

  it.each([
    ["States.ArrayPartition($.numbers, 0)", "chunk size of 1 or more"],
    ["States.ArrayPartition(1, 2)", "needs an array as argument 1"],
    ["States.ArrayPartition($.numbers)", "takes two arguments"],
    ["States.ArrayRange(1, 9, 0)", "a step other than 0"],
    ["States.ArrayRange(1, 1001, 1)", "makes 1001 elements"],
    ["States.ArrayRange(1, 9)", "takes 3 arguments"],
    ["States.ArrayGetItem($.numbers, 9)", "reads index 9"],
    ["States.ArrayGetItem($.numbers, -1)", "reads index -1"],
    ["States.Base64Encode($.long)", "takes up to 10000"],
    ["States.Hash('abc', 'SHA-3')", "needs one of MD5"],
    ["States.JsonMerge($.first, $.second, true)", "needs false"],
    ["States.JsonMerge($.first, 1, false)", "needs an object as argument 2"],
    ["States.MathAdd(2147483648, 1)", "takes integers from"],
    ["States.MathAdd('1', 1)", "needs a number as argument 1"],
    ["States.MathRandom(5, 5)", "an end greater than its start"],
    ["States.MathRandom(5)", "takes two arguments"],
    ["States.UUID(1)", "takes no arguments"],
  ])("refuses %s", (expression, reason) => {
    // Given a call Step Functions documents as one it will not take.
    // When it runs, the failure says why.
    assertStringIncludes(refusalFor(expression), reason);
  });
});
