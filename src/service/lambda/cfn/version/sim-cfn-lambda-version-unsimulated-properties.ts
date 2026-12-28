import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

const reasons = new Map([
  [
    "ProvisionedConcurrencyConfig",
    "Provisioned concurrency is not simulated, so an invocation runs with none",
  ],
  [
    "RuntimePolicy",
    "Runtime version updates are not simulated, so the policy has nothing to govern",
  ],
  [
    "CodeSha256",
    "Simulated Lambda holds a digest of its own for the code, so the digest is not compared",
  ],
]);

/**
 * Record the properties of a version or an alias that simulated Lambda has no
 * behaviour for, which leaves the Resource deployed without them.
 */
export function ignoreUnsimulatedVersionProperties(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): void {
  for (const name of Object.keys(properties)) {
    const reason = reasons.get(name);

    if (reason !== undefined) {
      resource.ignoreProperty(name, reason);
    }
  }
}
