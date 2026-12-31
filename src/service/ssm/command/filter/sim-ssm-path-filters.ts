import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import type { SimSsmParameterVersion } from "../../parameter/sim-ssm-parameter-version.js";
import type { SimSsmParameterFilter } from "../parameter/query.command.js";
import { simSsmPathFilterKeys } from "./sim-ssm-parameter-filter-keys.js";
import {
  simSsmFilterMatcher,
  simSsmFilterOption,
  simSsmFilterValues,
  simSsmInvalidFilterKey,
} from "./sim-ssm-parameter-filter-reading.js";

type SimSsmVersionTest = (
  parameter: SimSsmParameter,
  version: SimSsmParameterVersion,
) => boolean;

/**
 * Read the ParameterFilters of a GetParametersByPath request.
 *
 * What comes back picks the version of a parameter to list, and picks none
 * for a parameter the filters leave out. A `Label` filter lists the version
 * holding the label. Without one the current version is listed.
 */
export function simSsmPathFilters(
  filters: readonly SimSsmParameterFilter[] | undefined,
): (parameter: SimSsmParameter) => SimSsmParameterVersion | undefined {
  const labels = (filters ?? [])
    .filter((filter) => filter.Key === "Label")
    .map((filter) => {
      simSsmFilterOption(filter, ["Equals"]);

      return simSsmFilterValues(filter);
    });
  const tests = (filters ?? [])
    .filter((filter) => filter.Key !== "Label")
    .map((filter) => versionFilter(filter));

  return (parameter) => {
    const candidates =
      labels.length === 0 ? [parameter.currentVersion] : parameter.history;

    return candidates.findLast(
      (version) =>
        labels.every((values) => holdsLabel(parameter, version, values)) &&
        tests.every((test) => test(parameter, version)),
    );
  };
}

function versionFilter(filter: SimSsmParameterFilter): SimSsmVersionTest {
  const key = simSsmPathFilterKeys.get(filter.Key ?? "");

  if (key === undefined) {
    throw simSsmInvalidFilterKey("GetParametersByPath", filter);
  }

  const matches = simSsmFilterMatcher(filter, key);

  return (parameter, version) => matches(key.read(parameter, version));
}

function holdsLabel(
  parameter: SimSsmParameter,
  version: SimSsmParameterVersion,
  labels: readonly string[],
): boolean {
  return labels.some(
    (label) => parameter.labels.versionFor(label) === version.version,
  );
}
