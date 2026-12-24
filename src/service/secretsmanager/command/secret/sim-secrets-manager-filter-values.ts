import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimListSecretsFilter } from "./secret.command.js";

const mostValues = 10;
const longestValue = 512;
const allowedValue = /^!?[a-zA-Z0-9 :_@/+=.\-!]*$/u;

/**
 * The values of a filter, refusing any Secrets Manager does not take.
 */
export function simSecretsManagerFilterValues(
  filter: SimListSecretsFilter,
): readonly string[] {
  const values = filter.Values ?? [];

  if (values.length === 0 || values.length > mostValues) {
    throw new SimSecretsManagerInvalidParameterException(
      `Filter ${String(filter.Key)} takes between 1 and ${String(mostValues)} Values`,
    );
  }

  const refused = values.find(
    (value) => value.length > longestValue || !allowedValue.test(value),
  );

  if (refused !== undefined) {
    throw new SimSecretsManagerInvalidParameterException(
      `Filter value '${refused}' is too long or contains a character ` +
        `Secrets Manager does not allow in a filter`,
    );
  }

  return values;
}
