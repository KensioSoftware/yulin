import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimLambdaAliasRoutingConfig } from "../../function/version/sim-lambda-alias-routing.js";

/**
 * Read an AWS::Lambda::Alias `RoutingConfig` as the CreateAlias input it
 * stands for.
 *
 * The template writes the weights as a list of `FunctionVersion` and
 * `FunctionWeight` pairs. One that does not read as a second version with a
 * weight is recorded as ignored, and the alias is deployed at its own version.
 */
export function simCfnLambdaAliasRoutingConfig(
  resource: SimCfnResource,
  value: SimCfnTemplateValue | undefined,
  functionVersion: string,
): SimLambdaAliasRoutingConfig | undefined {
  if (value === undefined) {
    return undefined;
  }

  const listed = isRecord(value) ? value["AdditionalVersionWeights"] : value;
  const weights = Array.isArray(listed) ? listed.map(weightOf) : [undefined];

  if (
    weights.length > 1 ||
    weights.some(
      (weight) => weight === undefined || weight[0] === functionVersion,
    )
  ) {
    resource.ignoreProperty(
      "RoutingConfig",
      "RoutingConfig takes one AdditionalVersionWeights entry, with a " +
        "FunctionVersion other than the alias's own and a FunctionWeight from " +
        "0 to 1, so the alias sends all its traffic to its FunctionVersion",
    );

    return undefined;
  }

  return {
    AdditionalVersionWeights: Object.fromEntries(
      weights.filter((weight) => weight !== undefined),
    ),
  };
}

/**
 * One version and its weight, or nothing where an entry is not one.
 *
 * Either can be written as a string or a number, as CloudFormation takes both.
 */
function weightOf(
  entry: SimCfnTemplateValue,
): readonly [string, number] | undefined {
  const version = scalarOf(entry, "FunctionVersion");
  const weight = Number(scalarOf(entry, "FunctionWeight") ?? NaN);

  return version !== undefined &&
    /^\d+$/.test(version) &&
    weight >= 0 &&
    weight <= 1
    ? [version, weight]
    : undefined;
}

function scalarOf(
  entry: SimCfnTemplateValue,
  name: "FunctionVersion" | "FunctionWeight",
): string | undefined {
  const value = isRecord(entry)
    ? new Map(Object.entries(entry)).get(name)
    : undefined;

  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;
}
