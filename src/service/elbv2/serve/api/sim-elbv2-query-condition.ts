import type { SimQueryFields } from "../../../../serve/http/api/query/sim-query-request.js";
import type { SimQueryOutput } from "../../../../serve/http/api/query/sim-query-result.js";
import {
  queryList,
  queryMembers,
  queryScalarList,
} from "../../../../serve/http/api/query/sim-query-result.js";
import { elbV2QueryStated, elbV2QueryValues } from "./sim-elbv2-query-input.js";
import { elbV2QueryStructure } from "./sim-elbv2-query-result.js";

/**
 * The per-field configurations a condition states its values in as text.
 *
 * ELB takes a host name or a path in two forms, a plain `Values` list and a
 * configuration named after the field, and every other field in its
 * configuration alone.
 */
const valueConfigs = [
  "HostHeaderConfig",
  "PathPatternConfig",
  "HttpHeaderConfig",
  "HttpRequestMethodConfig",
  "SourceIpConfig",
];

/**
 * The configuration whose values are keys and values rather than text.
 */
const queryStringConfig = "QueryStringConfig";

/**
 * Read the conditions a rule matches a request with.
 */
export function elbV2QueryConditions(
  fields: SimQueryFields,
): readonly Record<string, unknown>[] | undefined {
  return fields.list("Conditions", (condition) => ({
    ...Object.fromEntries(
      valueConfigs.map((config) => [
        config,
        elbV2QueryStated({
          HttpHeaderName: condition.text(`${config}.HttpHeaderName`),
          Values: elbV2QueryValues(condition, `${config}.Values`),
          RegexValues: elbV2QueryValues(condition, `${config}.RegexValues`),
        }),
      ]),
    ),
    [queryStringConfig]: elbV2QueryStated({
      Values: condition.list(`${queryStringConfig}.Values`, (pair) => ({
        Key: pair.text("Key"),
        Value: pair.text("Value"),
      })),
    }),
    Field: condition.text("Field"),
    Values: elbV2QueryValues(condition, "Values"),
    RegexValues: elbV2QueryValues(condition, "RegexValues"),
  }));
}

/**
 * Write one condition as ELB reports it back.
 */
export function elbV2QueryConditionMembers(condition: SimQueryOutput): string {
  const configs = valueConfigs
    .map((config) =>
      elbV2QueryStructure(
        condition,
        config,
        (values) =>
          queryMembers(values, ["HttpHeaderName"]) +
          queryScalarList(values, "Values") +
          queryScalarList(values, "RegexValues"),
      ),
    )
    .join("");

  return (
    queryMembers(condition, ["Field"]) +
    queryScalarList(condition, "Values") +
    queryScalarList(condition, "RegexValues") +
    configs +
    elbV2QueryStructure(condition, queryStringConfig, (values) =>
      queryList(values, "Values", (pair) =>
        queryMembers(pair, ["Key", "Value"]),
      ),
    )
  );
}
