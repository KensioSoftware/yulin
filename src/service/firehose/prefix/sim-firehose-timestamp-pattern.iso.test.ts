import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimFirehoseTimestampPattern } from "./sim-firehose-timestamp-pattern.js";

describe("The runs of letters in a Firehose timestamp pattern", () => {
  it.each(["ddd", "aa", "MMMMMM", "DDDD"])(
    "refuses %s, which is longer than Java takes",
    (pattern) => {
      const error = assertThrowsError(
        () => new SimFirehoseTimestampPattern(pattern),
      );

      assertIdentical(error.name, "InvalidArgumentException");
      assertStringIncludes(error.message, "too many");
    },
  );

  it.each(["MMMMM", "LLLLL", "EEEEE"])(
    "refuses the narrow form %s, which it does not write",
    (pattern) => {
      const error = assertThrowsError(
        () => new SimFirehoseTimestampPattern(pattern),
      );

      assertIdentical(error.name, "SimFirehoseUnsimulatedFeature");
      assertStringIncludes(error.message, "narrow form");
    },
  );
});
