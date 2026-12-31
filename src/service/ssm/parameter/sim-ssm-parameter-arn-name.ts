import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimSsmValidationException } from "../error/sim-ssm.error.js";
import { ssmParameterArnPrefix } from "./sim-ssm-parameter-arn.js";

/**
 * The parameter name inside a requested ARN, or the request itself where it
 * is a name already.
 *
 * GetParameter, GetParameters and GetParameterHistory take either. An ARN in
 * another Account or Region names a parameter shared through AWS RAM.
 * Sharing is absent from this simulation, and such an ARN is refused by name.
 */
export function simSsmParameterNameInArn(
  requested: string,
  accountRegionScope: SimAwsAccountRegionScope,
): string {
  const trimmed = requested.trim();

  if (!trimmed.startsWith("arn:")) {
    return requested;
  }

  const prefix = ssmParameterArnPrefix(accountRegionScope);

  if (!trimmed.startsWith(prefix)) {
    throw new SimSsmValidationException(
      `Parameter ARN '${trimmed}' is outside ${prefix}*. Parameters shared ` +
        `from another Account are not simulated.`,
    );
  }

  return trimmed.slice(prefix.length);
}
