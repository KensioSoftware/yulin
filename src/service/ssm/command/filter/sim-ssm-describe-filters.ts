import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import { SimSsmParameterPath } from "../../parameter/sim-ssm-parameter-path.js";
import type { SimSsmParameterFilter } from "../parameter/query.command.js";
import {
  simSsmDescribeFilterKeys,
  simSsmTagFilterKey,
} from "./sim-ssm-parameter-filter-keys.js";
import {
  simSsmFilterMatcher,
  simSsmFilterOption,
  simSsmFilterValues,
  simSsmInvalidFilterKey,
} from "./sim-ssm-parameter-filter-reading.js";

const tagKeyPrefix = "tag:";

type SimSsmParameterTest = (parameter: SimSsmParameter) => boolean;

/**
 * Read the ParameterFilters of a DescribeParameters request.
 *
 * A parameter is listed when it matches every filter. It matches a filter
 * when it matches any of that filter's values.
 */
export function simSsmDescribeFilters(
  filters: readonly SimSsmParameterFilter[] | undefined,
  accountRegionScope: SimAwsAccountRegionScope,
): SimSsmParameterTest {
  const tests = (filters ?? []).map((filter) =>
    describeFilter(filter, accountRegionScope),
  );

  return (parameter) => tests.every((test) => test(parameter));
}

function describeFilter(
  filter: SimSsmParameterFilter,
  accountRegionScope: SimAwsAccountRegionScope,
): SimSsmParameterTest {
  const name = filter.Key ?? "";

  if (name === "Path") {
    return pathFilter(filter, accountRegionScope);
  }

  if (name !== tagKeyPrefix && name.startsWith(tagKeyPrefix)) {
    return tagFilter(filter, name.slice(tagKeyPrefix.length));
  }

  const key = simSsmDescribeFilterKeys.get(name);

  if (key === undefined) {
    throw simSsmInvalidFilterKey("DescribeParameters", filter);
  }

  const matches = simSsmFilterMatcher(filter, key);

  return (parameter) => matches(key.read(parameter, parameter.currentVersion));
}

function pathFilter(
  filter: SimSsmParameterFilter,
  accountRegionScope: SimAwsAccountRegionScope,
): SimSsmParameterTest {
  const recursive =
    simSsmFilterOption(filter, ["OneLevel", "Recursive"]) === "Recursive";
  const paths = simSsmFilterValues(filter).map(
    (path) => new SimSsmParameterPath({ path, accountRegionScope }),
  );

  return (parameter) =>
    paths.some((path) => path.contains(parameter, recursive));
}

/**
 * A tag filter naming no values matches every parameter that has the tag.
 */
function tagFilter(
  filter: SimSsmParameterFilter,
  tagKey: string,
): SimSsmParameterTest {
  const key = simSsmTagFilterKey(tagKey);

  if (filter.Values === undefined) {
    simSsmFilterOption(filter, key.options);

    return (parameter) =>
      key.read(parameter, parameter.currentVersion) !== undefined;
  }

  const matches = simSsmFilterMatcher(filter, key);

  return (parameter) => matches(key.read(parameter, parameter.currentVersion));
}
