import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertThrowsError,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";
import { SimLogsFilterPattern } from "./sim-logs-filter-pattern.js";

describe("SimLogsFilterPattern", () => {
  it("matches everything when there is no pattern", () => {
    // Given no pattern, and an empty one.
    const none = new SimLogsFilterPattern();
    const empty = new SimLogsFilterPattern(" ".repeat(3));

    // Then both match any message, as an omitted filter pattern does.
    assertTrue(none.matches("anything at all"));
    assertTrue(empty.matches("anything at all"));
  });

  it("matches a term as a case sensitive substring", () => {
    // Given a single term.
    const pattern = new SimLogsFilterPattern("ERROR");

    // Then it matches a message containing it, in that case only.
    assertTrue(pattern.matches("2026-08-16 ERROR order failed"));
    assertFalse(pattern.matches("2026-08-16 error order failed"));
    assertFalse(pattern.matches("everything is fine"));
  });

  it("requires every term where several are given", () => {
    // Given two terms with nothing between them.
    const pattern = new SimLogsFilterPattern("ERROR orders");

    // Then a message has to carry both.
    assertTrue(pattern.matches("ERROR in orders service"));
    assertFalse(pattern.matches("ERROR in billing service"));
  });

  it("matches any alternative where terms are prefixed with a question mark", () => {
    // Given two alternatives.
    const pattern = new SimLogsFilterPattern("?ERROR ?WARN");

    // Then either one is enough, and neither is not.
    assertTrue(pattern.matches("ERROR order failed"));
    assertTrue(pattern.matches("WARN retrying"));
    assertFalse(pattern.matches("INFO all good"));
  });

  it("excludes a term prefixed with a hyphen", () => {
    // Given a required term and an excluded one.
    const pattern = new SimLogsFilterPattern("ERROR -Throttling");

    // Then the excluded term keeps a message out however well it otherwise
    // matches.
    assertTrue(pattern.matches("ERROR order failed"));
    assertFalse(pattern.matches("ERROR Throttling from downstream"));
  });

  it("matches a quoted phrase, spaces and all", () => {
    // Given a phrase and an escaped quote inside one.
    const phrase = new SimLogsFilterPattern('"order has no items"');
    const quoted = new SimLogsFilterPattern(String.raw`"say \"hello\""`);

    // Then the whole phrase has to appear, rather than its words separately.
    assertTrue(phrase.matches("ValidationError: order has no items"));
    assertFalse(phrase.matches("order is fine, has no problems, no items"));
    assertTrue(quoted.matches('the handler logged say "hello" once'));
  });

  it("refuses a quoted term that was never closed", () => {
    // When a pattern opens a quote and does not close it.
    const error = assertThrowsError(
      () => new SimLogsFilterPattern('"order has no items'),
    );

    // Then it is refused rather than read as whatever is left.
    assertInstanceOf(error, SimLogsInvalidParameterException);
  });

  it("refuses a term with nothing in it", () => {
    // When a prefix is given with no term after it.
    const error = assertThrowsError(() => new SimLogsFilterPattern("ERROR -"));

    // Then it is refused.
    assertInstanceOf(error, SimLogsInvalidParameterException);
  });

  it("ignores the alternatives in a pattern holding any other term", () => {
    // Given two alternatives beside a required term, which is a mix
    // CloudWatch Logs documents itself as ignoring the alternatives in.
    const pattern = new SimLogsFilterPattern("?ERROR ?ARGUMENTS REQUEST");

    // Then only the required term decides.
    assertTrue(pattern.matches("[INFO] REQUEST FAILED"));
    assertFalse(pattern.matches("[ERROR 420] INVALID ARGUMENTS"));
  });

  it("matches everything with the documented quoted space", () => {
    // Then a pattern of one quoted space matches any line with a space in it.
    assertTrue(new SimLogsFilterPattern('" "').matches("order handled"));
  });

  it.for([
    ["%AUTHORIZED%", "[ERROR 401] UNAUTHORIZED REQUEST", true],
    ["%^[hc]at%", "hat stand", true],
    ["%^[hc]at%", "a hat", false],
    ["%colou?r%", "colour", true],
    ["%a{,3}b%", "aaab", true],
    ["%^starting|^shutting down%", "shutting down now", true],
    [String.raw`%10\.10\.0\.1%`, "from 10.10.0.1", true],
    [String.raw`%10\.10\.0\.1%`, "from 10010.0.1", false],
    [String.raw`%\x28\d+\x29%`, "retry (3)", true],
    ["ERROR -%tim.*out%", "ERROR timed out", false],
    ["?%ERR% ?WARN", "ERROR", true],
    ["100%", "100% done", true],
    ["%used", "disk %used 90", true],
  ] as const)("reads %s against %s", ([text, message, expected]) => {
    // Given a pattern holding a regular expression, or a lone percent sign.
    // Then it matches as the expression does.
    assertIdentical(new SimLogsFilterPattern(text).matches(message), expected);
  });

  it.for(["%time(d)?out%", "%wow!%", "%é%", String.raw`%\bword%`, "%[a%"])(
    "refuses the regular expression %s",
    (text) => {
      // When an expression outside the documented subset is given.
      const error = assertThrowsError(() => new SimLogsFilterPattern(text));

      // Then it is refused.
      assertInstanceOf(error, SimLogsInvalidParameterException);
    },
  );

  it("refuses a pattern over 1024 characters long", () => {
    // Then the longest pattern is taken and one a character longer is not.
    assertTrue(
      new SimLogsFilterPattern("a".repeat(1024)).matches("a".repeat(1024)),
    );
    assertInstanceOf(
      assertThrowsError(() => new SimLogsFilterPattern("a".repeat(1025))),
      SimLogsInvalidParameterException,
    );
  });
});
