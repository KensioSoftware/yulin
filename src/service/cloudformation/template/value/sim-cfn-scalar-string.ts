import type { SimCfnTemplateValue } from "./sim-cfn-template-value.js";

/**
 * Read a template scalar as the string CloudFormation reads it as.
 *
 * A string is itself, and a number or boolean is its string form. A list, an
 * object, null or a missing value has no such string, and is undefined here.
 */
export function simCfnScalarString(
  value: SimCfnTemplateValue | undefined,
): string | undefined {
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }

  return undefined;
}
