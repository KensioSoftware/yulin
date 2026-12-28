import { SimLambdaValidationException } from "../../error/sim-lambda.error.js";
import { requireLambdaEnum } from "./sim-lambda-validated-member.js";

/** The instruction set a function's code was built for. */
export type SimLambdaArchitecture = "arm64" | "x86_64";

/**
 * Validate the `Architectures` of a request, which real Lambda takes as a list
 * holding exactly one.
 */
export function requireLambdaArchitecture(
  architectures: readonly string[] | undefined,
): SimLambdaArchitecture | undefined {
  if (architectures === undefined) {
    return undefined;
  }

  if (architectures.length !== 1) {
    throw new SimLambdaValidationException(
      `1 validation error detected: Value '[${architectures.join(", ")}]' at ` +
        "'architectures' failed to satisfy constraint: Member must have " +
        "length equal to 1",
    );
  }

  return requireLambdaEnum("architectures", architectures[0], [
    "x86_64",
    "arm64",
  ]);
}
