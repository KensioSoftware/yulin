import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { prefixesFor } from "./sim-athena-partition-narrowing.fixture.js";
import { simAthenaTablePartitions } from "./sim-athena-table-partitions.js";

const first = "s3://rainlytics-logs/logs/2026-08-24/";
const second = "s3://rainlytics-logs/logs/2026-08-25/";
const third = "s3://rainlytics-logs/logs/2026-08-26/";

describe("the partitions a range in a WHERE clause narrows a query to", () => {
  it.each([
    ["day BETWEEN '2026-08-24' AND '2026-08-25'", [first, second]],
    ["day between '2026-08-25' and '2026-12-31'", [second, third]],
    ["day >= '2026-08-25'", [second, third]],
    ["day > '2026-08-25'", [third]],
    ["day <= '2026-08-25'", [first, second]],
    ["day < '2026-08-25'", [first]],
    ["day >= '2026-08-25' AND day < '2026-08-26'", [second]],
    ["day > '2026-08-24' AND day IN ('2026-08-24', '2026-08-26')", [third]],
    ["(status = 200 AND (t.day >= '2026-08-26')) AND bot", [third]],
    ["\"day\" >= '2026-08-26' AND (bot OR uri = '/a.css')", [third]],
    ["day >= '2026-08' AND day <= '2026-08-24T00'", [first]],
  ])("reads what %s leaves in", (where, expected) => {
    // Given a table projecting three days.
    // When a query filtering on a range of days reads them.
    const prefixes = prefixesFor(`SELECT * FROM t WHERE ${where}`);

    // Then only the days in the range are read.
    assertArrayEquals(prefixes, expected);
  });

  it("reads nothing for a range with its bounds the wrong way round", () => {
    // Given a BETWEEN no value can satisfy.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM t WHERE day BETWEEN '2026-08-26' AND '2026-08-24'",
    );

    // Then none is.
    assertArrayEmpty(prefixes);
  });

  it.each([
    ["day <> '2026-08-25'"],
    ["day != '2026-08-25'"],
    ["day NOT BETWEEN '2026-08-24' AND '2026-08-25'"],
    ["NOT day BETWEEN '2026-08-24' AND '2026-08-25'"],
    ["NOT (day >= '2026-08-26')"],
    ["day >= '2026-08-26' OR bot"],
    ["day >= latest"],
    ["day BETWEEN earliest AND '2026-08-24'"],
    ["day BETWEEN '2026-08-26' AND latest"],
    ["day >= '2026-08' || '-01'"],
    ["day BETWEEN '2026-08-26' AND '2026-08' || '-31'"],
    ["'x' || day >= '2026-08-26'"],
    ["'x' || t.day >= '2026-08-26'"],
    ["(day >= '2026-08-26') = false"],
    ["(bot AND day >= '2026-08-26') IS NOT TRUE"],
    ["false = (day >= '2026-08-26' AND (bot))"],
    ["length(day) > '2026-08-26'"],
    ["other.day >= '2026-08-26'"],
  ])("leaves every partition in for %s", (where) => {
    // Given a filter that lets other days through, or whose bound is more
    // than a literal.
    // When its partitions are read.
    const prefixes = prefixesFor(`SELECT * FROM t WHERE ${where}`);

    // Then all three stay in.
    assertArrayLength(prefixes, 3);
  });

  it("leaves every partition in where the ON of an outer join gives a range", () => {
    // Given a LEFT JOIN matching only the later days of the table it keeps.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM t LEFT JOIN signups s " +
        "ON s.visitor = t.visitor AND t.day >= '2026-08-26'",
    );

    // Then all three stay in. A row from an earlier day is answered with no
    // signup beside it.
    assertArrayLength(prefixes, 3);
  });

  it("leaves every partition in where a range filters what a subquery works out", () => {
    // Given a query finding the visitors first seen on or after a day.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM (SELECT visitor, min(day) AS day FROM t " +
        "GROUP BY visitor) WHERE day >= '2026-08-26'",
    );

    // Then all three stay in. A visitor's first day is only known once every
    // day has been read.
    assertArrayLength(prefixes, 3);
  });

  it("leaves every partition in where a range sits around a subquery", () => {
    // Given a range around a subquery passing the day through.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM (SELECT * FROM t) WHERE day >= '2026-08-26'",
    );

    // Then all three stay in. A range narrows its own SELECT alone.
    assertArrayLength(prefixes, 3);
  });

  it("narrows a subquery compared to a value", () => {
    // Given a range in a subquery whose answer an operator takes.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM signups WHERE total = " +
        "(SELECT max(total) FROM t WHERE day >= '2026-08-26')",
    );

    // Then only the days in the range are read.
    assertArrayEquals(prefixes, [third]);
  });

  it("narrows a subquery by the range in its own WHERE", () => {
    // Given a range inside a common table expression.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "WITH recent AS (SELECT * FROM t WHERE day >= '2026-08-26'), " +
        "named AS (SELECT * FROM recent) SELECT * FROM named",
    );

    // Then only the days in the range are read.
    assertArrayEquals(prefixes, [third]);
  });

  it("reads what a range in one read and a value in another ask for", () => {
    // Given a UNION of a range of days and a single day.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT uri FROM t WHERE day >= '2026-08-26' " +
        "UNION ALL SELECT uri FROM t WHERE day = '2026-08-24'",
    );

    // Then both halves have their days, and the day between is left alone.
    assertArrayEquals(prefixes, [first, third]);
  });

  it.each([
    ["varchar(10)", 1],
    ["int", 3],
    ["date", 3],
  ])("narrows a %s key to %i partitions", (type, expected) => {
    // Given a partition key of one type.
    // When a query compares it to a range of strings.
    const prefixes = prefixesFor(
      "SELECT * FROM t WHERE day >= '2026-08-26'",
      type,
    );

    // Then only a key holding strings is narrowed. Any other type orders
    // its values another way.
    assertArrayLength(prefixes, expected);
  });

  it("narrows registered partitions by a range", () => {
    // Given a table with two days registered against it.
    const table = {
      name: "t",
      databaseName: "rainlytics",
      parameters: {},
      partitionKeys: [{ Name: "day", Type: "string" }],
      storageDescriptor: { Location: "s3://rainlytics-logs/" },
    };
    const registered = ["2026-08-24", "2026-08-25"].map((day) => ({
      values: [day],
      storageDescriptor: undefined,
    }));

    // When a query reads the later one through a range.
    const partitions = simAthenaTablePartitions({
      table,
      registered,
      queryString: "SELECT * FROM t WHERE day > '2026-08-24'",
      now: new Date("2026-08-26T12:00:00.000Z"),
    });

    // Then only that day's prefix is read.
    assertArrayEquals(
      partitions.map((partition) => partition.prefix),
      ["s3://rainlytics-logs/day=2026-08-25/"],
    );
  });

  it("refuses a range alone on an injected column", () => {
    // Given a table whose day is injected.
    const table = {
      name: "t",
      databaseName: "rainlytics",
      parameters: {
        "projection.enabled": "true",
        "projection.day.type": "injected",
      },
      partitionKeys: [{ Name: "day", Type: "string" }],
      storageDescriptor: { Location: "s3://rainlytics-logs/" },
    };

    // When a query gives it a range and names no value.
    // Then the query is refused, since a range names no partition to read.
    assertThrowsError(() =>
      simAthenaTablePartitions({
        table,
        registered: [],
        queryString: "SELECT * FROM t WHERE day > '2026-08-24'",
        now: new Date("2026-08-26T12:00:00.000Z"),
      }),
    );
  });
});
