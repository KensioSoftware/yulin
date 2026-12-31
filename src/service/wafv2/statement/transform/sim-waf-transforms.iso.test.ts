import { assertIdentical, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { simWafStatementMatches } from "../../sim-wafv2.fixture.js";
import { compileSimWafTextTransformations } from "../sim-waf-text-transformation.js";

const r = String.raw;

describe("SimWafV2 text transformations", () => {
  it.each<[string, string, string]>([
    ["BASE64_DECODE", "YXR0YWNr", "attack"],
    ["BASE64_DECODE", "YXR0*YWNr", "YXR0*YWNr"],
    ["BASE64_DECODE", "YQ==", "a"],
    ["BASE64_DECODE", "A", "A"],
    ["BASE64_DECODE", "YQ=", "YQ="],
    ["BASE64_DECODE_EXT", "YXR0*YWNr", "attack"],
    ["CMD_LINE", r`C^md  "/c";DIR`, "cmd/c dir"],
    ["CMD_LINE_UNIX", r` /bin/c'a't   "X" `, "/bin/cat x"],
    ["CMD_LINE_WIN", r`c^md.exe  C:\\Windows`, r`cmd.exe c:\windows`],
    ["COMPRESS_WHITE_SPACE", "a \t\n b", "a b"],
    ["CSS_DECODE", r`ja\vascript\3a x`, "javascript:x"],
    ["CSS_DECODE", "a\\\nb", "ab"],
    ["CSS_DECODE", r`\ff21`, "A"],
    ["ESCAPE_SEQ_DECODE", r`\x41\101\n\?\q`, `AA\n?${r`\q`}`],
    ["ESCAPE_SEQ_DECODE", r`\x4A\x4a`, "JJ"],
    ["HEX_DECODE", "617474", "att"],
    ["HEX_DECODE", "617", "617"],
    ["HTML_ENTITY_DECODE", "&lt;&#x61;&#98;&LPAR;", "<ab("],
    [
      "HTML_ENTITY_DECODE",
      "&nbsp;&bogus;&#x110000;",
      "\u{A0}&bogus;&#x110000;",
    ],
    ["JS_DECODE", r`\x61\u0062\143\n\q\uff41`, "abc\nqa"],
    ["JS_DECODE_EXT", r`C:\dir\'\x61`, r`C:\dir'a`],
    ["LOWERCASE", "ATTACK", "attack"],
    ["NORMALIZE_PATH", "/a/./b/../c//d", "/a/c/d"],
    ["NORMALIZE_PATH", "/../a/b/..", "/a/"],
    ["NORMALIZE_PATH", "../../a/", "../../a/"],
    ["NORMALIZE_PATH_WIN", r`a\b\..\c`, "a/c"],
    ["REMOVE_COMMENTS_CHAR", "a/*b*/c--#", "abc"],
    ["REMOVE_NULLS", "a\0b", "ab"],
    ["REMOVE_WHITESPACE", "a \u{A0}\tb", "ab"],
    ["REPLACE_COMMENTS", "a/*b*/c/*d", "a c "],
    ["REPLACE_NULLS", "a\0b", "a b"],
    ["SQL_HEX_DECODE", "x=0x414243", "x=ABC"],
    ["TRIM", " a ", "a"],
    ["TRIM_LEFT", " a ", "a "],
    ["TRIM_RIGHT", " a ", " a"],
    ["UPPERCASE", "attack", "ATTACK"],
    ["URL_DECODE", "%61+b", "a b"],
    ["URL_DECODE_UNI", "%u0061%62", "ab"],
  ])("applies %s to %j", (Type, value, expected) => {
    // Given a rule applying one transformation.
    const transform = compileSimWafTextTransformations(
      [{ Priority: 0, Type }],
      "rule",
    );

    // Then the value it compares is the transformed one.
    assertIdentical(transform(value), expected);
  });

  it.each([
    ["COMBINE_DUPLICATE_QUERY_ARGS_BY_COMMA", "?id=un&x=1&id=ion", "un,ion"],
    ["COMBINE_DUPLICATE_QUERY_ARGS_BY_COMMA", "?id&id=union", ",union"],
    ["REPLACE_SEMICOLONS_WITH_AMPERSANDS", "?a=1;id=union", "union"],
    ["URL_DECODE", "?a=1%26id=union", "union"],
  ])("applies %s before the query is split", async (Type, query, value) => {
    // Given a rule transforming the query string ahead of reading an argument.
    const matches = await simWafStatementMatches(new SimAws().wafV2(), {
      ByteMatchStatement: {
        SearchString: value,
        PositionalConstraint: "EXACTLY",
        FieldToMatch: { SingleQueryArgument: { Name: "id" } },
        PreParseTextTransformations: [{ Priority: 0, Type }],
        TextTransformations: [{ Priority: 0, Type: "NONE" }],
      },
    });

    // Then the argument is found where the transformed query has it.
    assertTrue(matches(new Request(`https://example.test/${query}`)));
  });
});
