import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimListSecretsFilter } from "./secret.command.js";
import { simSecretsManagerFilterMatcher } from "./sim-secrets-manager-filter-matcher.js";
import { simSecretsManagerFilterValues } from "./sim-secrets-manager-filter-values.js";

const mostFilters = 10;
const negation = "!";

function readFilter(
  filter: SimListSecretsFilter,
): (secret: SimSecretsManagerSecret) => boolean {
  const matcher = simSecretsManagerFilterMatcher(filter.Key);
  const values = simSecretsManagerFilterValues(filter);

  return (secret) =>
    values.some((value) =>
      value.startsWith(negation)
        ? !matcher(secret, value.slice(negation.length))
        : matcher(secret, value),
    );
}

/**
 * Read the Filters of a ListSecrets or BatchGetSecretValue request as one test
 * of a secret.
 *
 * A secret has to match every filter, and matches a filter by matching any of
 * its values. A value starting with `!` matches the secrets the rest of it
 * does not.
 */
export function simSecretsManagerSecretFilter(
  filters: readonly SimListSecretsFilter[] = [],
): (secret: SimSecretsManagerSecret) => boolean {
  if (filters.length > mostFilters) {
    throw new SimSecretsManagerInvalidParameterException(
      `A request takes at most ${String(mostFilters)} Filters`,
    );
  }

  const tests = filters.map((filter) => readFilter(filter));

  return (secret) => tests.every((matches) => matches(secret));
}
