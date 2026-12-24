// CloudFormation property names come from a fixed list in this codebase.
// oxlint-disable security/detect-object-injection

import type { SimCfnResource } from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Whether a Resource declares a property.
 */
export function simCfnSecretsManagerDeclares(
  properties: SimCfnTemplateValueRecord,
  name: string,
): boolean {
  return properties[name] !== undefined;
}

/**
 * Record the properties a Resource is deployed without acting on, each with
 * the reason.
 */
export function simCfnSecretsManagerIgnoreProperties(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
  unsimulated: ReadonlyMap<string, string>,
): void {
  for (const [name, reason] of unsimulated) {
    if (simCfnSecretsManagerDeclares(properties, name)) {
      resource.ignoreProperty(name, reason);
    }
  }
}
