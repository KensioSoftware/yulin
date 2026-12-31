import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import { simCfnElbV2AuthenticateAction } from "../property/sim-cfn-elbv2-authenticate-action.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { simCfnTemplateSignature } from "../../../cloudformation/stack/update/sim-cfn-template-signature.js";

/**
 * The properties of each ELBv2 Resource type that real CloudFormation replaces
 * the Resource for. It applies a change to any other property to the deployed
 * Resource.
 *
 * https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/AWS_ElasticLoadBalancingV2.html
 */
const replacingProperties: ReadonlyMap<string, readonly string[]> = new Map([
  ["LoadBalancer", ["Name", "Scheme", "Type"]],
  [
    "TargetGroup",
    [
      "Name",
      "TargetType",
      "Protocol",
      "ProtocolVersion",
      "Port",
      "VpcId",
      "IpAddressType",
      "QuicCidEncryptionEnabled",
    ],
  ],
  ["Listener", ["LoadBalancerArn"]],
  ["ListenerRule", ["ListenerArn"]],
]);

/**
 * Whether the change between two definitions of an ELBv2 Resource can be
 * applied to the deployed one.
 *
 * The properties are compared as the template writes them, before intrinsic
 * resolution, because that is all the update plan has. Two expressions
 * resolving to the same name replace the Resource.
 */
export function simCfnElbV2UpdatesInPlace(
  resourceTypeName: string,
  current: SimCfnResource,
  updated: SimCfnResource,
): boolean {
  const replacing = replacingProperties.get(resourceTypeName);

  // A Resource whose creation was skipped has nothing deployed to change.
  if (replacing === undefined || current.simResource === undefined) {
    return false;
  }

  // One that would now be skipped is taken down, as a create would leave it.
  if (simCfnElbV2AuthenticateAction(updated.properties) !== undefined) {
    return false;
  }

  return replacing.every(
    (name) =>
      !simCfnElbV2PropertyChanged(current.properties, updated.properties, name),
  );
}

/**
 * Whether two sets of properties say different things about any of the named
 * ones. A property left out signs as null, which no declared value can match.
 */
export function simCfnElbV2PropertyChanged(
  current: SimCfnTemplateValueRecord,
  updated: SimCfnTemplateValueRecord,
  ...names: readonly string[]
): boolean {
  return names.some(
    (name) => signature(current, name) !== signature(updated, name),
  );
}

function signature(
  properties: SimCfnTemplateValueRecord,
  name: string,
): string {
  // oxlint-disable-next-line security/detect-object-injection -- fixed names.
  return simCfnTemplateSignature(properties[name] ?? null);
}
