import type { SimSsmParameter } from "../../parameter/sim-ssm-parameter.js";
import type { SimSsmParameterVersion } from "../../parameter/sim-ssm-parameter-version.js";

/**
 * How one filter key compares a value.
 */
export type SimSsmFilterOption =
  | "BeginsWith"
  | "Contains"
  | "Equals"
  | "OneLevel"
  | "Recursive";

/**
 * One filter key, the comparisons it takes and what it reads. The first
 * option is the one a filter naming none gets.
 */
export interface SimSsmFilterKey {
  readonly options: readonly SimSsmFilterOption[];
  readonly read: (
    parameter: SimSsmParameter,
    version: SimSsmParameterVersion,
  ) => string | undefined;
}

const textOptions = ["Equals", "BeginsWith"] as const;

const typeKey: SimSsmFilterKey = {
  options: textOptions,
  read: (parameter) => parameter.type.value,
};

const keyIdKey: SimSsmFilterKey = {
  options: textOptions,
  read: (_parameter, version) => version.keyId,
};

/**
 * The keys GetParametersByPath filters by, besides `Label`.
 */
export const simSsmPathFilterKeys: ReadonlyMap<string, SimSsmFilterKey> =
  new Map([
    ["Type", typeKey],
    ["KeyId", keyIdKey],
  ]);

/**
 * The keys DescribeParameters filters by, besides `Path` and `tag:<key>`.
 */
export const simSsmDescribeFilterKeys: ReadonlyMap<string, SimSsmFilterKey> =
  new Map<string, SimSsmFilterKey>([
    ["Type", typeKey],
    ["KeyId", keyIdKey],
    [
      "Name",
      {
        options: ["Equals", "BeginsWith", "Contains"],
        read: (parameter) => parameter.name.value,
      },
    ],
    [
      "Tier",
      { options: textOptions, read: (_parameter, version) => version.tier },
    ],
    [
      "DataType",
      { options: textOptions, read: (_parameter, version) => version.dataType },
    ],
  ]);

/**
 * The key that filters by one tag.
 */
export function simSsmTagFilterKey(tagKey: string): SimSsmFilterKey {
  return {
    options: textOptions,
    read: (parameter) =>
      new Map(Object.entries(parameter.tags.record())).get(tagKey),
  };
}
