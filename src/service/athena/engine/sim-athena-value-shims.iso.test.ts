import { assertIdentical, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  anAggregatedExpression,
  anAnsweredExpression,
} from "./sim-athena-shim.fixture.js";

const document = '\'{"tenant":{"name":"acme","live":true},"tags":["a","b"]}\'';

describe("Trino's JSON and array functions on SQLite", () => {
  it("reads a scalar out of a JSON document by its path", async () => {
    // Given a document with a nested object in it.
    // When a path reaches a scalar, and when one reaches the object itself.
    // Then the scalar comes back and the object answers null, as Trino has it.
    assertIdentical(
      await anAnsweredExpression(
        `json_extract_scalar(${document}, '$.tenant.name')`,
      ),
      "acme",
    );
    assertIdentical(
      await anAnsweredExpression(
        `json_extract_scalar(${document}, '$.tenant.live')`,
      ),
      "true",
    );
    assertIdentical(
      await anAnsweredExpression(
        `json_extract_scalar(${document}, '$.tenant')`,
      ),
      null,
    );
    assertIdentical(
      await anAnsweredExpression(
        `json_extract_scalar(${document}, '$.absent')`,
      ),
      null,
    );
  });

  it("answers null where there is nothing to read", async () => {
    // Given a null document, text that is not JSON, and no path.
    // When each is read.
    // Then none of them fails the query.
    assertIdentical(
      await anAnsweredExpression("json_extract_scalar(NULL, '$.a')"),
      null,
    );
    assertIdentical(
      await anAnsweredExpression("json_extract_scalar('not json', '$.a')"),
      null,
    );
    assertIdentical(
      await anAnsweredExpression(`json_extract_scalar(${document}, NULL)`),
      null,
    );
  });

  it("counts an array and reads an element of one", async () => {
    // Given an array column held as JSON text.
    // When it is counted and indexed.
    // Then Trino's indexing is what answers. It counts from one, counts back
    // from the end for a negative index, and has no element at zero.
    assertIdentical(
      await anAnsweredExpression(`cardinality(json_extract(${document}, '$'))`),
      null,
    );
    assertIdentical(await anAnsweredExpression(`cardinality('["a","b"]')`), 2);
    assertIdentical(await anAnsweredExpression("cardinality('4')"), null);
    assertIdentical(
      await anAnsweredExpression(`element_at('["a","b"]', 2)`),
      "b",
    );
    assertIdentical(
      await anAnsweredExpression(`element_at('["a","b"]', 9)`),
      null,
    );
    assertIdentical(
      await anAnsweredExpression(`element_at('["a"]', NULL)`),
      null,
    );
  });

  it("reads a map by its key", async () => {
    // Given a map column held as JSON text.
    // When it is read by a key it has and by one it has not.
    // Then the value comes back, and the absent key answers null.
    assertIdentical(
      await anAnsweredExpression(`element_at('{"a":1}', 'a')`),
      1,
    );
    assertIdentical(
      await anAnsweredExpression(`element_at('{"a":1}', 'b')`),
      null,
    );
    assertIdentical(await anAnsweredExpression("element_at('4', 'a')"), null);
  });
});

describe("Trino's string functions on SQLite", () => {
  it("matches a regular expression", async () => {
    // Given a value and three patterns.
    // When each is matched.
    // Then a pattern SQLite's own regular expressions cannot take answers
    // null rather than failing the query.
    assertIdentical(await anAnsweredExpression("regexp_like('abc', 'b+')"), 1);
    assertIdentical(await anAnsweredExpression("regexp_like('abc', '^z')"), 0);
    assertIdentical(
      await anAnsweredExpression("regexp_like('abc', '(')"),
      null,
    );
    assertIdentical(await anAnsweredExpression("regexp_like(NULL, 'b')"), null);
  });

  it("splits a value and finds a substring in one", async () => {
    // Given a path and a word inside it.
    // When each function reads it.
    // Then both count from one. A field off either end answers nothing, and
    // so does a field below the first.
    assertIdentical(
      await anAnsweredExpression("split_part('a/b/c', '/', 2)"),
      "b",
    );
    assertIdentical(
      await anAnsweredExpression("split_part('a/b', '/', 9)"),
      null,
    );
    assertIdentical(
      await anAnsweredExpression("split_part(NULL, '/', 1)"),
      null,
    );
    assertIdentical(await anAnsweredExpression("strpos('abc', 'c')"), 3);
    assertIdentical(await anAnsweredExpression("strpos('abc', 'z')"), 0);
    assertIdentical(await anAnsweredExpression("strpos('abc', NULL)"), null);
  });

  it("says whether a value starts with a prefix", async () => {
    // Given a path, prefixes it does and does not start with, and nulls.
    // When starts_with reads each pair.
    // Then it answers SQLite's true and false, and null where either
    // argument is null, the way Trino answers any function over a null.
    assertIdentical(
      await anAnsweredExpression("starts_with('/_r/a', '/_r')"),
      1,
    );
    assertIdentical(
      await anAnsweredExpression("starts_with('/a/_r', '/_r')"),
      0,
    );
    assertIdentical(await anAnsweredExpression("starts_with('/a', '')"), 1);
    assertIdentical(
      await anAnsweredExpression("starts_with('/A', '/a')"),
      0,
      "the comparison keeps case",
    );
    assertIdentical(await anAnsweredExpression("starts_with(NULL, '/')"), null);
    assertIdentical(
      await anAnsweredExpression("starts_with('/a', NULL)"),
      null,
    );
  });

  it("cuts a value into an array of its parts", async () => {
    // Given a delimited value, an empty one, and a null.
    // When each is split.
    // Then the parts come back as the JSON text an array is held as, and an
    // empty value answers with one empty part the way Trino does.
    assertIdentical(
      await anAnsweredExpression("split('a,b,c', ',')"),
      '["a","b","c"]',
    );
    assertIdentical(await anAnsweredExpression("split('', ',')"), '[""]');
    assertIdentical(
      await anAnsweredExpression("split('a,,b', ',')"),
      '["a","","b"]',
    );
    assertIdentical(await anAnsweredExpression("split(NULL, ',')"), null);
    assertIdentical(await anAnsweredExpression("split('a,b', NULL)"), null);
  });

  it("leaves the rest of the value in the last part under a limit", async () => {
    // Given a value with three parts in it.
    // When a limit is put on how many come back.
    // Then the last part carries everything left, and a limit past the parts
    // changes nothing. An explicit null limit answers null, since a Trino
    // function answers null for any null argument.
    assertIdentical(
      await anAnsweredExpression("split('a.b.c', '.', 2)"),
      '["a","b.c"]',
    );
    assertIdentical(
      await anAnsweredExpression("split('a.b', '.', 9)"),
      '["a","b"]',
    );
    assertIdentical(
      await anAnsweredExpression("split('a.b', '.', NULL)"),
      null,
    );
  });

  it("refuses an empty delimiter and a limit below one", async () => {
    // Given a value to split.
    // When the delimiter is empty and when the limit is zero.
    // Then the statement raises, and the engine fails the query.
    // Trino refuses both, where JavaScript would split an empty delimiter a
    // character at a time and answer something else.
    await assertThrowsErrorAsync(async () =>
      anAnsweredExpression("split('abc', '')"),
    );
    await assertThrowsErrorAsync(async () =>
      anAnsweredExpression("split('a.b', '.', 0)"),
    );
  });

  it("refuses starts_with over anything but two arguments", async () => {
    // Given a value.
    // When starts_with is called with one argument and with three.
    // Then the statement raises, and the engine fails the query. Trino
    // takes exactly two, and a lenient shim would answer either call.
    await assertThrowsErrorAsync(async () =>
      anAnsweredExpression("starts_with('/a')"),
    );
    await assertThrowsErrorAsync(async () =>
      anAnsweredExpression("starts_with('/a', '/', '/')"),
    );
  });
});

describe("Trino's approximate aggregates on SQLite", () => {
  it("counts distinct values exactly", async () => {
    // Given four values, one of them repeated and one of them null.
    // When they are counted.
    // Then the count is exact rather than approximate, which is the
    // simulation being more accurate than AWS.
    assertIdentical(
      await anAggregatedExpression("approx_distinct(value)", [
        "a",
        "b",
        "a",
        null,
      ]),
      2,
    );
    assertIdentical(
      await anAggregatedExpression("approx_distinct(value)", [1, 2]),
      2,
    );
  });

  it("takes a percentile at the nearest rank", async () => {
    // Given four numbers.
    // When a percentile is taken, and when the percentile itself is null.
    // Then the value at that rank answers, a null percentile falls back to
    // the median, and a column of nulls answers null.
    assertIdentical(
      await anAggregatedExpression(
        "approx_percentile(value, 0.5)",
        [1, 2, 3, 4],
      ),
      3,
    );
    assertIdentical(
      await anAggregatedExpression("approx_percentile(value, 1)", [1, 2, 3, 4]),
      4,
    );
    assertIdentical(
      await anAggregatedExpression("approx_percentile(value, NULL)", [10, 20]),
      20,
    );
    assertIdentical(
      await anAggregatedExpression("approx_percentile(value, 0.5)", [null]),
      null,
    );
  });
});
