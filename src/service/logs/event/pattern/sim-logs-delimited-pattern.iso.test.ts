import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsError,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import { SimLogsFilterPattern } from "../sim-logs-filter-pattern.js";

describe("space-delimited CloudWatch Logs filter patterns", () => {
  // The access log line and the patterns over it are the ones the
  // TestMetricFilter API reference documents.
  const access =
    "127.0.0.1 - frank [10/Oct/2000:13:25:15 -0700] " +
    '"GET /index.html HTTP/1.0" 404 1534';
  const failure = "ERROR 09/25/2014 12:00:02 Failed to process request";

  it.for([
    [access, "[ip, identity, user_id, timestamp, request, status_code, size]"],
    [access, "[..., status_code=404, size]"],
    [access, "[..., request=*.html*, status_code=4*,]"],
    [access, "[ip, ..., size > 1000]"],
    [access, String.raw`[ip=%127\.0\.0\.[1-9]%, ...]`],
    [access, "[..., status_code = 404 || status_code = 410, bytes]"],
    [access, '[ip, identity = "-", ...]'],
    [access, "[]"],
    [access, "[...]"],
    [failure, "[w1=ERROR, w2]"],
    [failure, "[w1=ERROR || w1=%WARN%, w2]"],
    [failure, "[w1!=INFO && w1!=WARNING, w2]"],
    [failure, "[(level=ERROR), message=*process*]"],
  ] as const)("matches %s with %s", ([message, pattern]) => {
    // Given a log line and a pattern that describes it.
    // When the line is matched against the pattern.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then it matches.
    assertTrue(matched);
  });

  it.for([
    [access, "[..., status_code=200, size]"],
    [access, "[ip, ..., size > 2000]"],
    // The status is a number, and the request is not.
    [access, "[..., request > 1, status_code, size]"],
    [failure, "[w1!=ERROR && w1!=WARNING, w2]"],
    [failure, "[w1=INFO, w2]"],
    // There are fewer words in the line than fields in the pattern.
    ["ERROR", "[w1=ERROR, w2]"],
    ["ERROR", "[w1=ERROR, ..., w2]"],
  ] as const)("does not match %s with %s", ([message, pattern]) => {
    // Given a log line and a pattern that describes some other line.
    // When the line is matched against the pattern.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then it does not match.
    assertFalse(matched);
  });

  it("names the fields it extracts, and numbers the rest", () => {
    // Given a pattern naming two fields, after an ellipsis and before a blank.
    const pattern = new SimLogsFilterPattern(
      "[..., request=*.html*, status_code=4*,]",
    );

    // When the documented line is matched.
    const match = pattern.match(access);

    // Then the values are the ones the API reference shows, with the brackets
    // and quotation marks taken off.
    assertObjectEquals(match?.extractedValues ?? {}, {
      $1: "127.0.0.1",
      $2: "-",
      $3: "frank",
      $4: "10/Oct/2000:13:25:15 -0700",
      $request: "GET /index.html HTTP/1.0",
      $status_code: "404",
      $7: "1534",
    });
  });

  it("gives the last field the rest of a longer line", () => {
    // Given a pattern with two fields.
    const pattern = new SimLogsFilterPattern("[level, message]");

    // When a line of many words is matched.
    const match = pattern.match(failure);

    // Then the last field holds everything after the first.
    assertObjectEquals(match?.extractedValues ?? {}, {
      $level: "ERROR",
      $message: "09/25/2014 12:00:02 Failed to process request",
    });
  });

  it.for([
    ["[level=ERROR, message", "end with ]"],
    ["[..., level, ...]", "only one ..."],
    ["[level message]", "did not expect message"],
    ["[level=ERROR || severity=ERROR, message]", "two names"],
    ["[level=, message]", "expected a value"],
    ["[=ERROR, message]", "expected a field name"],
    ["[a=%a%, b=%b%, c=%c%]", "at most 2 regular"],
  ] as const)("refuses %s", ([pattern, reason]) => {
    // When a pattern CloudWatch Logs could not read is compiled.
    const error = assertThrowsError(() => new SimLogsFilterPattern(pattern));

    // Then it is refused, saying what is wrong with it.
    assertInstanceOf(error, SimLogsInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });

  it.for([
    ["[value=*ab*, ...]", "xxabxx rest", true],
    ["[value=ab*ba, ...]", "aba rest", false],
    ["[value=a*b*c, ...]", "a-b-b-c rest", true],
    ["[value=a*b*c, ...]", "a-c rest", false],
  ] as const)("reads the wildcards of %s", ([pattern, message, matches]) => {
    // When a field is compared with an operand holding wildcards.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then its literal parts have to appear in order, without overlapping.
    assertIdentical(matched, matches);
  });

  it("settles a long field that nearly matches", () => {
    // Given a pattern of many wildcards, and fields that fail at the last
    // character.
    const pattern = new SimLogsFilterPattern(
      `[value=${"*a".repeat(12)}*b, ...]`,
    );
    const letters = `${"a".repeat(5000)}c`;
    const digits = `${"1".repeat(50_000)}x`;

    // When they are matched.
    // Then the answer comes back without trying every way to split the field.
    assertFalse(pattern.matches(`${letters} ${digits}`));
  });

  it.for([
    [String.raw`%^\{,2\}$%`, "{,2}", true],
    [String.raw`%^\{,2\}$%`, "{0,2}", false],
    ["%^[{,]$%", "0", false],
    ["%^a{,2}$%", "aa", true],
    ["%^a{,2}$%", "aaa", false],
  ] as const)("reads the braces of %s", ([pattern, message, matches]) => {
    // When a regular expression holds a brace followed by a comma.
    const matched = new SimLogsFilterPattern(pattern).matches(message);

    // Then only a quantifier is read as "at most".
    assertIdentical(matched, matches);
  });
});
