import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import { simCfnTemplateSignature } from "../../../cloudformation/stack/update/sim-cfn-template-signature.js";

/**
 * The properties a service is replaced for.
 *
 * Real CloudFormation changes `LaunchType` and `LoadBalancers` without
 * replacing the service. Simulated UpdateService takes neither, so a change to
 * one of those replaces it here.
 */
const replacedFor: readonly string[] = [
  "Cluster",
  "ServiceName",
  "SchedulingStrategy",
  "LaunchType",
  "LoadBalancers",
];

/**
 * Whether the change between two definitions of a service replaces it.
 *
 * The properties are read as the template writes them, before intrinsics are
 * resolved. Two expressions that resolve to the same value count as a change.
 */
export function simCfnEcsServiceReplaced(
  current: SimCfnResource,
  updated: SimCfnResource,
): boolean {
  return replacementSignature(current) !== replacementSignature(updated);
}

function replacementSignature(resource: SimCfnResource): string {
  return simCfnTemplateSignature(
    replacedFor.map(
      // oxlint-disable-next-line security/detect-object-injection -- fixed property names.
      (name) => resource.properties[name] ?? null,
    ),
  );
}
