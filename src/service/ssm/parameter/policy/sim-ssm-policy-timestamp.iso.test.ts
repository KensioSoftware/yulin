import { assertIdentical, assertUndefined } from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSsmPolicyTimestamp } from "./sim-ssm-policy-timestamp.js";

describe("SSM policy timestamps", () => {
  it.for([
    ["2027-02-28T09:00:00.000Z", "2027-02-28T09:00:00.000Z"],
    ["2028-02-29T09:00Z", "2028-02-29T09:00:00.000Z"],
    // The example in the Parameter Store user guide.
    ["2019-11-01T22:13:48.87+10:30:00", "2019-11-01T11:43:48.870Z"],
    ["2027-01-01T00:00:00-05:00", "2027-01-01T05:00:00.000Z"],
    ["2027-01-01T00:00:00+00:00:30", "2026-12-31T23:59:30.000Z"],
  ] as const)("reads %s", ([text, expected]) => {
    // Given a timestamp in one of the two documented formats.
    // When it is read.
    const milliseconds = simSsmPolicyTimestamp(text);

    // Then it is the instant the text names.
    assertIdentical(milliseconds, Date.parse(expected));
  });

  it.for([
    "2027-02-30T09:00:00.000Z",
    "2027-13-01T09:00:00Z",
    "2027-01-01T24:00:00Z",
    "2027-01-01T09:00:00+19:00",
    "2027-01-01T09:00:00",
    "tomorrow",
    20_270_101,
  ])("refuses %s", (value) => {
    // Given a value that names no instant in either format.
    // When it is read, then there is nothing to read.
    assertUndefined(simSsmPolicyTimestamp(value));
  });
});
