import {
  assertFalse,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsError,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import { SimLogsFilterPattern } from "../sim-logs-filter-pattern.js";

describe("JSON CloudWatch Logs filter patterns", () => {
  // The two events and most of the patterns are the ones the CloudWatch Logs
  // user guide documents, with the outcome it documents for each.
  const trail = JSON.stringify({
    eventType: "UpdateTrail",
    sourceIPAddress: "111.111.111.111",
    arrayKey: ["value", "another value"],
    objectList: [
      { name: "a", id: 1 },
      { name: "b", id: 2 },
    ],
    SomeObject: null,
    "cluster.name": "c",
  });
  const users = JSON.stringify({
    user: { id: 1, email: "John.Stiles@example.com" },
    users: [
      { id: 2, email: "John.Doe@example.com" },
      { id: 3, email: "Jane.Doe@example.com" },
    ],
    actions: ["GET", "PUT", "DELETE"],
    coordinates: [
      [0, 1, 2],
      [4, 5, 6],
      [7, 8, 9],
    ],
  });
  const request = JSON.stringify({
    latency: 50,
    status: 404,
    code: "404",
    route: 'GET "orders"',
    isCold: true,
    isRetry: false,
  });

  it.for([
    [trail, '{ $.eventType = "UpdateTrail" }'],
    [trail, "{$.eventType=UpdateTrail}"],
    [trail, "{ $.sourceIPAddress != 123.123.* }"],
    [trail, '{ $.arrayKey[0] = "value" }'],
    [trail, "{ $.eventType = %Trail% }"],
    [trail, "{ $.arrayKey[*] = %val.{2}% }"],
    [trail, String.raw`{ $.* = %111\.111\.111\.1[0-9]{1,2}% }`],
    [trail, `{ $.['cluster.name'] = "c" }`],
    [trail, `{ $['cluster.name'] = "c" }`],
    [trail, "{ $.SomeObject IS NULL }"],
    [trail, "{ $.SomeOtherObject NOT EXISTS }"],
    [trail, "{ $.objectList[*].id = 2 }"],
    [
      users,
      '{ ($.user.id = 1) && ($.users[0].email = "John.Doe@example.com") }',
    ],
    [
      users,
      '{ $.user.email = "John.Stiles@example.com" || ' +
        '$.coordinates[0][1] = "nonmatch" && $.actions[2] = "nonmatch" }',
    ],
    [request, "{ $.latency = * }"],
    [request, "{ $.latency >= 50 && $.latency <= 5e+1 }"],
    [request, "{ $.latency > 49.5 && $.latency < 51 }"],
    [request, "{ $.latency > -1 }"],
    [request, "{ $.status = 4* }"],
    [request, "{ $.status != 500 }"],
    [request, '{ $.code = "404" }'],
    [request, String.raw`{ $.route = "*\"orders\"" }`],
    [request, "{ $.isCold IS TRUE && $.isRetry IS FALSE }"],
  ] as const)("matches %s with %s", ([message, pattern]) => {
    // Given a JSON log event and a pattern that describes it.
    // When the event is matched against the pattern.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then it matches.
    assertTrue(matched);
  });

  it.for([
    [
      users,
      '{ ($.user.email = "John.Stiles@example.com" || ' +
        '$.coordinates[0][1] = "nonmatch") && $.actions[2] = "nonmatch" }',
    ],
    [
      users,
      '{ ($.user.id = 2 && $.users[0].email = "nonmatch") || ' +
        '$.actions[2] = "GET" }',
    ],
    // A selector pointing at an array or an object matches nothing.
    [trail, "{ $.arrayKey = * }"],
    [trail, "{ $.arrayKey != something }"],
    // Nor does one pointing at nothing, or past the end of a value.
    [trail, "{ $.missing != something }"],
    [trail, "{ $.eventType.deeper = * }"],
    [trail, "{ $.toString = * }"],
    [trail, "{ $.eventType NOT EXISTS }"],
    [trail, "{ $.eventType = updatetrail }"],
    [request, "{ $.isCold = true }"],
    [request, "{ $.isCold IS NULL }"],
    // A JSON string is no number, however it reads.
    [request, "{ $.code > 400 }"],
  ] as const)("does not match %s with %s", ([message, pattern]) => {
    // Given a JSON log event and a pattern that describes some other event.
    // When the event is matched against the pattern.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then it does not match.
    assertFalse(matched);
  });

  it("matches no event that is not a whole JSON object", () => {
    // Given a pattern an event with no such field would satisfy.
    const pattern = new SimLogsFilterPattern("{ $.level NOT EXISTS }");

    // Then a plain line, a line with a prefix before its JSON, and a JSON
    // value that is no object all fail to match.
    assertFalse(pattern.matches("ERROR order failed"));
    assertFalse(pattern.matches('2026-08-16 INFO {"order":1}'));
    assertFalse(pattern.matches("42"));
    assertTrue(pattern.matches('{"order":1}'));
  });

  it("extracts the fields the pattern names", () => {
    // Given a pattern naming two fields, one of which the event may lack.
    const pattern = new SimLogsFilterPattern(
      "{ $.status = 404 || $.missing = * }",
    );

    // When an event with only one of them is matched.
    const match = pattern.match(request);

    // Then the one it has is extracted, as text.
    assertObjectEquals(match?.extractedValues ?? {}, { "$.status": "404" });
  });

  it.for([
    ['{ $.level = "ERROR"', "end with }"],
    ["{}", "expected a property selector"],
    ["{ level = ERROR }", "expected a property selector"],
    ["{ $ = ERROR }", "could not read"],
    ['{ $.["cluster.name"] = "c" }', "could not read"],
    ["{ $.level }", "expected an operator"],
    ["{ $.level = }", "expected a value"],
    ['{ $.level = "ERROR }', "could not read"],
    ["{ $.arn = arn:aws:s3 }", "double quotation marks"],
    ["{ $.level IS MISSING }", "IS takes"],
    ["{ $.level IS NOT NULL }", "IS takes"],
    ["{ $.level EXISTS }", "expected an operator"],
    ["{ $.level NOT NULL }", "followed by EXISTS"],
    ["{ ($.level = ERROR }", "not closed"],
    ["{ $.level = ERROR) }", "did not expect"],
    ["{ $.latency > fast }", "compares numbers"],
    ['{ $.latency > "5" }', "compares numbers"],
    ["{ $.a[*].b[*] = 1 }", "more than 1 wildcard"],
    ["{ $.a[*]=1 || $.b[*]=1 || $.c[*]=1 || $.d[*]=1 }", "at most 3"],
    ["{ $.a = %a% || $.b = %b% || $.c = %c% }", "at most 2 regular"],
  ] as const)("refuses %s", ([pattern, reason]) => {
    // When a pattern CloudWatch Logs could not read is compiled.
    const error = assertThrowsError(() => new SimLogsFilterPattern(pattern));

    // Then it is refused, saying what is wrong with it.
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, "Invalid filter pattern");
    assertStringIncludes(error.message, reason);
  });

  it("takes a JSON object and no other JSON value", () => {
    // Given a pattern looking for a missing property.
    const pattern = new SimLogsFilterPattern("{ $.level NOT EXISTS }");

    // Then an object without it matches, and a value of another kind does not.
    assertTrue(pattern.matches("{}"));

    for (const message of ["[]", "null", "5"]) {
      assertFalse(pattern.matches(message));
    }
  });
});
