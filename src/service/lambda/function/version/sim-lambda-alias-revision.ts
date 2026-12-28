import { SimLambdaPreconditionFailedException } from "../../error/sim-lambda.error.js";

/**
 * Refuse a request naming a `RevisionId` other than the alias's current one.
 * A request may leave it out.
 */
export function assertLambdaAliasRevision(
  current: string,
  requested: string | undefined,
): void {
  if (requested !== undefined && requested !== current) {
    throw new SimLambdaPreconditionFailedException(
      "The Revision Id provided does not match the latest Revision Id. " +
        "Call the GetFunction/GetAlias API to retrieve the latest Revision Id",
    );
  }
}
