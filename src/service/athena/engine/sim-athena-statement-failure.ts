import { SimAthenaShimRefusal } from "./sim-athena-shim-refusal.js";

/** What SQLite says when a statement calls a function it has no definition for. */
const missingFunction = /^no such function: (?<name>\S+)/u;

/** What a test can still do about a query the engine failed. */
const escapeHatch =
  `Declare what this exact query answers with through results() to answer ` +
  `it without the engine.`;

/**
 * A statement SQLite accepted far enough to fail it on evaluation.
 *
 * Two shapes end here. One is a call to a function the engine carries no shim
 * for (SQLite refuses it as the statement is prepared). Athena fails a query
 * calling a function it lacks with `FUNCTION_NOT_FOUND`, and the reason opens
 * the same way. The other is an error SQLite raises while it steps through the
 * rows, such as `malformed JSON` from a `json_each`.
 *
 * Both fail the query whether or not the engine is strict. Falling back to the
 * declared result would answer with the default, which is usually no rows at
 * all, and a report built on that query reads as one where nothing happened.
 */
export class SimAthenaStatementFailure extends Error {
  public override readonly name = "SimAthenaStatementFailure";
}

/**
 * The failure one error from preparing a statement becomes, where it names a
 * missing function.
 *
 * Any other refusal at that step (a column the table has not got, say) is the
 * engine reaching its limits, and it comes back unchanged to turn the query
 * down.
 */
export function simAthenaPreparationFailure(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  const name = missingFunction.exec(message)?.groups?.["name"];

  if (name === undefined) {
    return error;
  }

  const lowered = name.toLowerCase();

  return new SimAthenaStatementFailure(
    `FUNCTION_NOT_FOUND: Function '${lowered}' not registered. The simulated ` +
      `Athena query engine has no implementation of ${lowered}, and Athena ` +
      `fails a query calling a function it does not have. ${escapeHatch}`,
    { cause: error },
  );
}

/**
 * The failure one error raised while stepping through a statement's rows
 * becomes.
 *
 * A function shim refusing a value is already its own failure and passes
 * through as it is.
 */
export function simAthenaEvaluationFailure(error: unknown): unknown {
  if (error instanceof SimAthenaShimRefusal) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error);

  return new SimAthenaStatementFailure(
    `The simulated Athena query engine could not evaluate this statement. ` +
      `SQLite failed it while reading rows (${message}). ${escapeHatch}`,
    { cause: error },
  );
}
