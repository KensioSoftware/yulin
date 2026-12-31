import { assertIdentical } from "@kensio/smartass";
import { describe, it } from "vitest";

import { readSimWafRegex } from "./sim-waf-regex.js";

/**
 * Whether a pattern finds something in a value, or what stopped it compiling.
 */
function found(pattern: string, value: string): boolean | string {
  const reading = readSimWafRegex(pattern);

  return reading.outcome === "compiled"
    ? reading.expression.test(value)
    : reading.outcome;
}

describe("SimWafV2 regular expressions", () => {
  it.each<[string, string, boolean]>([
    ["admin", "/ADMIN", false],
    ["(?i)admin", "/ADMIN", true],
    [String.raw`(?im)^b\z`, "a\nB", true],
    [String.raw`\Aadmin\z`, "admin", true],
    [String.raw`\Aadmin`, "/admin", false],
    [String.raw`admin\Z`, "admin\n", true],
    [String.raw`a\hb`, "a\tb", true],
    [String.raw`[\h]`, " ", true],
    [String.raw`\Q.*\E+`, ".**", true],
    [String.raw`\Q.*`, "ab", false],
    [String.raw`\x{61}\x62`, "ab", true],
    ["[[:digit:]]{3}", "a123", true],
    ["[^[:alpha:]]", "abc", false],
    ["[]a]b", "]b", true],
    ["[a[]", "[", true],
    ["[(?i)]", "?", true],
    ["(?P<name>a)b", "ab", true],
    ["a(?#comment)b", "ab", true],
    ["(?:a|b)(?=c)", "bc", true],
    ["(?i:a)b", "Ab", true],
    ["(?i:a)b", "AB", false],
    [String.raw`^\141\60$`, "a0", true],
    [String.raw`^\0(?#note)12$`, "\u{0}12", true],
    [String.raw`^\x4(?#note)1$`, "\u{4}1", true],
    [String.raw`^[\1\8]+$`, "\u{1}8", true],
  ])("reads %s against %j", (pattern, value, expected) => {
    // Then the pattern means here what it means to AWS WAF.
    assertIdentical(found(pattern, value), expected);
  });

  it.each([
    String.raw`(a)\1`,
    `${"(a)".repeat(10)}${String.raw`\10`}`,
    "[:alpha:]",
    "(?>a)",
    "(?(1)a)",
    "(*FAIL)",
    String.raw`\K`,
    "(?R)",
    "(",
  ])("reads %s as one AWS WAF refuses", (pattern) => {
    // Then the pattern is invalid.
    assertIdentical(found(pattern, ""), "invalid");
  });

  it.each([
    String.raw`\pL`,
    String.raw`[\pL]`,
    "[[:foo:]]",
    "a(?i)b",
    "(?|a)",
    String.raw`\x{1F600}`,
  ])("reads %s as one it has no way to write", (pattern) => {
    // Then a rule using it can be held.
    assertIdentical(found(pattern, ""), "unsimulated");
  });
});
