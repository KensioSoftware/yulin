import type { SimIamInterServiceAuthZ } from "../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimIamResourceTagAuthZ } from "../../iam/tag/sim-iam-resource-tag-auth-z.js";
import type { SimEcsTaggedResources } from "./sim-ecs-tagged-resources.js";

/**
 * IAM authorization that gives a policy the tags of whatever a request acts
 * on, as both `aws:ResourceTag/<key>` and `ecs:ResourceTag/<key>`.
 */
export function simEcsTagConditionIam(
  iam: SimIamInterServiceAuthZ,
  tagged: SimEcsTaggedResources,
): SimIamInterServiceAuthZ {
  return new SimIamResourceTagAuthZ(
    iam,
    (resource) => tagged.find(resource)?.toRecord(),
    "ecs",
  );
}
