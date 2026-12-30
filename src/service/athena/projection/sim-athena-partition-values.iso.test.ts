import { assertArrayEquals, assertArrayLength } from "@kensio/smartass";
import { describe, it } from "vitest";

import { prefixesFor } from "./sim-athena-partition-narrowing.fixture.js";
import { simAthenaTablePartitions } from "./sim-athena-table-partitions.js";

const third = "s3://rainlytics-logs/logs/2026-08-26/";

describe.each([["day = '2026-08-26'"], ["day IN ('2026-08-26')"]])(
  "the partitions %s narrows a query to",
  (term) => {
    it.each([
      [`t LEFT JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`t LEFT OUTER JOIN signups s ON (s.uri = t.uri AND t.${term})`],
      [`signups s RIGHT JOIN t ON s.visitor = t.visitor AND t.${term}`],
      [`t FULL JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`t LEFT JOIN a JOIN b ON a.uri = b.uri ON t.${term}`],
      [`t LEFT JOIN a ON a.uri IS DISTINCT FROM t.uri AND t.${term}`],
      [`(SELECT * FROM t) d LEFT JOIN signups s ON d.${term}`],
    ])("leaves every partition of a table an outer join keeps, %s", (from) => {
      // Given an outer join keeping every row of the table.
      // When its partitions are read.
      const prefixes = prefixesFor(`SELECT * FROM ${from}`);

      // Then all three stay in. A row the ON rejects is still answered.
      assertArrayLength(prefixes, 3);
    });

    it.each([
      [`t JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`t INNER JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`a LEFT JOIN b ON a.uri = b.uri JOIN t ON t.${term}`],
      [`a LEFT JOIN b USING (uri) JOIN t ON t.${term}`],
      [`a CROSS JOIN b JOIN t ON t.${term}`],
      [`t NATURAL LEFT JOIN a RIGHT JOIN b ON t.${term}`],
      [`t NATURAL FULL OUTER JOIN a RIGHT JOIN b ON t.${term}`],
      [`t NATURAL JOIN a RIGHT JOIN b ON t.${term}`],
      [`signups s LEFT JOIN t ON s.visitor = t.visitor AND t.${term}`],
      [`signups s LEFT JOIN (SELECT * FROM t) d ON d.${term}`],
      [`t RIGHT JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`a LEFT JOIN t RIGHT JOIN b ON t.${term} ON a.uri = b.uri`],
      [`a LEFT JOIN b ON a.uri IN (SELECT uri FROM t WHERE ${term})`],
      [`t LEFT JOIN signups s ON s.visitor = t.visitor WHERE t.${term}`],
    ])("narrows a table whose rejected rows a join drops, %s", (from) => {
      // Given a join that drops the table's rows its filter rejects.
      // When its partitions are read.
      const prefixes = prefixesFor(`SELECT * FROM ${from}`);

      // Then only the day the filter names is read.
      assertArrayEquals(prefixes, [third]);
    });

    it.each([
      ["(SELECT visitor, min(day) AS day FROM t GROUP BY visitor)"],
      ["(SELECT substr(day, 1, 10) day FROM t)"],
      ["(SELECT day || '' AS day FROM t)"],
      ["(SELECT day AS seen, signed_up AS day FROM t)"],
      ["(SELECT s.day, t.uri FROM t JOIN signups s ON s.uri = t.uri)"],
      ["(SELECT t.uri, s.* FROM t JOIN signups s ON s.uri = t.uri)"],
      ["(SELECT * FROM (SELECT max(day) AS day FROM t))"],
      ["(SELECT uri, day FROM t) s (day, uri)"],
      ["(SELECT *, row_number() OVER (ORDER BY day) AS place FROM t)"],
      ["(SELECT * FROM t ORDER BY uri LIMIT 10)"],
      ["(SELECT * FROM t UNION ALL SELECT * FROM t LIMIT 10)"],
      ["(SELECT day, uri FROM signups UNION ALL SELECT uri, day FROM t)"],
      ["(SELECT day, uri FROM signups UNION ALL SELECT s.*, day FROM t, s)"],
    ])("leaves every partition a subquery needs, %s", (subquery) => {
      // Given a subquery that needs every day to work out its rows, or
      // whose `day` is another column.
      // When the query around it filters on `day`.
      const prefixes = prefixesFor(`SELECT * FROM ${subquery} WHERE ${term}`);

      // Then all three stay in.
      assertArrayLength(prefixes, 3);
    });

    it.each([
      ["(SELECT DISTINCT day FROM t)"],
      ["(SELECT t.day AS day, uri FROM t)"],
      ['(SELECT uri, "day" "day" FROM t)'],
      ["(SELECT t.* FROM t JOIN signups s ON s.uri = t.uri)"],
      ["(SELECT day, count(*) AS hits FROM t GROUP BY day)"],
      ["(SELECT d.day FROM (SELECT * FROM t) d)"],
      ["(SELECT * FROM t UNION ALL SELECT * FROM t)"],
      ["(SELECT uri, at AS day FROM signups UNION SELECT uri, day FROM t)"],
    ])("narrows a subquery passing the column through, %s", (subquery) => {
      // Given a subquery answering with the partition column itself.
      // When the query around it filters on `day`.
      const prefixes = prefixesFor(`SELECT * FROM ${subquery} WHERE ${term}`);

      // Then only the day the filter names is read.
      assertArrayEquals(prefixes, [third]);
    });

    it.each([
      [`(${term}) = false`],
      [`(${term}) IS NOT TRUE`],
      [`(bot AND ${term}) IS NULL`],
      [`'x' || ${term}`],
      [`${term} = bot`],
    ])("leaves every partition in where %s uses it as an operand", (where) => {
      // Given a filter keeping rows its comparison rejects, or comparing
      // more than the column.
      // When its partitions are read.
      const prefixes = prefixesFor(`SELECT * FROM t WHERE ${where}`);

      // Then all three stay in.
      assertArrayLength(prefixes, 3);
    });

    it("narrows a subquery compared to a value", () => {
      // Given a subquery on either side of an operator.
      // When its partitions are read.
      const prefixes = prefixesFor(
        `SELECT * FROM signups WHERE (SELECT max(hits) FROM t WHERE (${term})) ` +
          `> 1 AND hits = (SELECT max(hits) FROM t WHERE ${term})`,
      );

      // Then the filter still belongs to the subquery's own WHERE.
      assertArrayEquals(prefixes, [third]);
    });

    it.each([
      [`t WHERE ${term}`],
      [`t JOIN signups s ON s.visitor = t.visitor AND t.${term}`],
      [`signups s LEFT JOIN t ON s.visitor = t.visitor AND t.${term}`],
      [`(SELECT uri, day FROM t) WHERE ${term}`],
    ])("gives an injected column its value from %s", (from) => {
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

      // When a query names its value.
      const partitions = simAthenaTablePartitions({
        table,
        registered: [],
        queryString: `SELECT * FROM ${from}`,
        now: new Date("2026-08-26T12:00:00.000Z"),
      });

      // Then that value's partition is read.
      assertArrayEquals(
        partitions.map((partition) => partition.prefix),
        ["s3://rainlytics-logs/day=2026-08-26/"],
      );
    });
  },
);

describe("the partitions an equality with a computed value reads", () => {
  it("leaves every partition in for a value put together from two", () => {
    // Given a day written as two strings joined together.
    // When its partitions are read.
    const prefixes = prefixesFor(
      "SELECT * FROM t WHERE day = '2026-08' || '-26'",
    );

    // Then all three stay in. The first string alone names no partition.
    assertArrayLength(prefixes, 3);
  });
});
