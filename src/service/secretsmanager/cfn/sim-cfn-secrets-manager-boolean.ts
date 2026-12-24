import type { SimCfnTemplateValue } from "../../cloudformation/template/value/sim-cfn-template-value.js";

const writtenBooleans: ReadonlyMap<unknown, boolean> = new Map<
  unknown,
  boolean
>([
  [true, true],
  ["true", true],
  ["True", true],
  [false, false],
  ["false", false],
  ["False", false],
]);

/**
 * Read a boolean written in any of the ways CloudFormation takes one.
 */
export function simCfnSecretsManagerBoolean(
  value: SimCfnTemplateValue | undefined,
): boolean | undefined {
  return writtenBooleans.get(value);
}
