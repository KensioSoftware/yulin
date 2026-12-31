import { SimWafMissingReferenceException } from "../error/sim-wafv2.error.js";
import type { SimWafScope } from "../scope/sim-waf-scope.js";
import type { SimWafResourceStore } from "./sim-waf-resource-store.js";
import type { SimWafResource } from "./sim-waf-resource.js";

interface SimWafReferencedResourceLookup<T extends SimWafResource> {
  readonly store: SimWafResourceStore<T>;
  readonly arn: string;

  /** The scope of the web ACL or rule group the rule is in. */
  readonly scope: SimWafScope;
  readonly ruleName: string;

  /** What the resource is called in the refusal. */
  readonly kindLabel: string;
}

/**
 * Get the resource a rule names, refusing one that is not there.
 *
 * A rule uses resources of its own scope. A `CLOUDFRONT` web ACL naming a
 * `REGIONAL` rule group finds none.
 */
export function requireSimWafReferencedResource<T extends SimWafResource>(
  lookup: SimWafReferencedResourceLookup<T>,
): T {
  const { arn, scope } = lookup;
  const resource = lookup.store.findByArn(arn);

  if (resource?.scope !== scope) {
    throw new SimWafMissingReferenceException(
      arn,
      `AWS WAF couldn't perform the operation because your resource doesn't ` +
        `exist: the rule ${lookup.ruleName} refers to the ` +
        `${lookup.kindLabel} ${arn}, and the ${scope} scope has none.`,
    );
  }

  return resource;
}
