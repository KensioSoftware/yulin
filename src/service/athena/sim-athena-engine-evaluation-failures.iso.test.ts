import {
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { anAnsweredQuery } from "./sim-athena-answered-query.fixture.js";
import {
  aCatalogTable,
  anEngineSimulation,
  aSeededJson,
  type SimAthenaEngineSimulation,
} from "./sim-athena-engine.fixture.js";

const requests = [
  { path: "/_r/welcome", visitor: "ada" },
  { path: "/pricing", visitor: "grace" },
];

/**
 * A simulation holding the requests, with the engine on.
 *
 * Nothing is declared, so a query the engine falls back on answers with the
 * default of no rows.
 */
async function aRequestSimulation(
  strict = false,
): Promise<SimAthenaEngineSimulation> {
  const simulation = await anEngineSimulation();

  aCatalogTable(simulation.simAws, {
    name: "requests",
    columns: [
      { Name: "path", Type: "string" },
      { Name: "visitor", Type: "string" },
    ],
  });

  await aSeededJson(simulation.simAws, "requests/part-0.json", requests);
  await simulation.simAws.athena().engine().enable({ strict });

  return simulation;
}

describe("an Athena query the engine cannot evaluate", () => {
  it("fails a call to a function it has no shim for", async () => {
    // Given the requests, with a lenient engine and nothing declared.
    const simulation = await aRequestSimulation();

    // When a query calls a Trino function nobody has shimmed.
    const answered = await anAnsweredQuery(
      simulation,
      "SELECT word_stem(path) AS stem FROM rainlytics.requests",
    );

    // Then the query fails the way Athena fails a function it lacks, and the
    // reason names the function.
    assertIdentical(answered.state, "FAILED");
    assertStringIncludes(
      answered.reason,
      "FUNCTION_NOT_FOUND: Function 'word_stem' not registered",
    );
  });

  it("fails a call to a function nobody has, in any case", async () => {
    // Given the requests, with a strict engine.
    const simulation = await aRequestSimulation(true);

    // When a query calls a function written in capitals under a CASE.
    const answered = await anAnsweredQuery(
      simulation,
      "SELECT CASE WHEN NO_SUCH_FN(path) THEN 'y' END FROM rainlytics.requests",
    );

    // Then the reason names it in lower case, as Athena does.
    assertIdentical(answered.state, "FAILED");
    assertStringIncludes(answered.reason, "Function 'no_such_fn'");
  });

  it("fails the whole union where one half calls a missing function", async () => {
    // Given the requests, with a lenient engine.
    const simulation = await aRequestSimulation();

    // When one half of a UNION ALL inside a subquery calls a missing function.
    const answered = await anAnsweredQuery(
      simulation,
      "SELECT visitor FROM (" +
        "SELECT visitor FROM rainlytics.requests WHERE path = '/pricing' " +
        "UNION ALL " +
        "SELECT visitor FROM rainlytics.requests WHERE word_stem(path) = 'r'" +
        ") AS everyone",
    );

    // Then the query fails. Falling back would empty both halves, and the
    // report would read as one where nobody did anything.
    assertIdentical(answered.state, "FAILED");
    assertStringIncludes(answered.reason, "Function 'word_stem'");
  });

  it("still answers a missing function from a declaration for the query", async () => {
    // Given the requests, and a declaration written against one statement.
    const simulation = await aRequestSimulation();
    const sql = "SELECT word_stem(path) AS stem FROM rainlytics.requests";

    simulation.simAws
      .athena()
      .results()
      .onQuery(sql, { columns: ["stem"], rows: [["declared"]] });

    // When that statement runs.
    const answered = await anAnsweredQuery(simulation, sql);

    // Then the declaration answers it, which is what the reason points at.
    assertIdentical(answered.state, "SUCCEEDED");
    assertObjectEquals(answered.rows, [["declared"]]);
  });

  it("fails an error SQLite raises while reading rows", async () => {
    // Given the requests, with a lenient engine.
    const simulation = await aRequestSimulation();

    // When a query sums past what a bigint holds.
    const answered = await anAnsweredQuery(
      simulation,
      "SELECT sum(9223372036854775807) AS total FROM rainlytics.requests",
    );

    // Then the query fails and the reason carries what SQLite said. Trino
    // fails the same sum on overflow.
    assertIdentical(answered.state, "FAILED");
    assertStringIncludes(answered.reason, "could not evaluate this statement");
    assertStringIncludes(answered.reason, "integer overflow");
  });
});
