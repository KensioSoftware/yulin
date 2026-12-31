import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import { simCfnTemplateSignature } from "../../../cloudformation/stack/update/sim-cfn-template-signature.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Whether the change between two definitions of a parameter replaces it.
 *
 * `Name` is the only property real CloudFormation replaces a parameter for. It
 * is read as the template writes it, before intrinsic resolution. Two
 * different expressions resolving to the same name replace the parameter.
 */
export function simCfnSsmParameterReplaced(
  current: SimCfnResource,
  updated: SimCfnResource,
): boolean {
  return nameSignature(current) !== nameSignature(updated);
}

/**
 * Whether the new template changes anything PutParameter writes.
 *
 * Tags change through their own commands, and leave the version alone.
 */
export function simCfnSsmParameterWritten(
  current: SimCfnTemplateValueRecord,
  updated: SimCfnTemplateValueRecord,
): boolean {
  return writtenSignature(current) !== writtenSignature(updated);
}

function writtenSignature(properties: SimCfnTemplateValueRecord): string {
  return simCfnTemplateSignature(
    Object.fromEntries(
      Object.entries(properties).filter(([name]) => name !== "Tags"),
    ),
  );
}

function nameSignature(resource: SimCfnResource): string {
  const name = resource.properties["Name"];

  return name === undefined ? "" : simCfnTemplateSignature(name);
}
