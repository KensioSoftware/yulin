import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import type { SimLambdaCodeSource } from "../../function/code/lambda-code-source.js";
import type { SimLambdaPackageType } from "../../function/settings/sim-lambda-function-settings.js";
import { requireLambdaEnum } from "../../function/settings/sim-lambda-validated-member.js";

/**
 * How a function's code is packaged, which a request may leave to its code.
 *
 * A request naming the other kind of package is refused. An in-process handler
 * stands in for either kind.
 */
export function simLambdaPackageType(
  requested: string | undefined,
  { kind }: SimLambdaCodeSource,
): SimLambdaPackageType {
  const packageType = requireLambdaEnum("packageType", requested, [
    "Zip",
    "Image",
  ]);
  const packaged = kind === "container-image" ? "Image" : "Zip";

  if (
    packageType !== undefined &&
    packageType !== packaged &&
    kind !== "handler-reference"
  ) {
    throw new SimLambdaInvalidParameterValueException(
      packaged === "Image"
        ? "Please don't provide ImageUri when creating a function with packageType Zip."
        : "Please provide ImageUri when creating a function with packageType Image.",
    );
  }

  return packageType ?? packaged;
}
