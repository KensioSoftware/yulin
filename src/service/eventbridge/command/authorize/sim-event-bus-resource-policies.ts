import type { SimIamResourcePolicyInput } from "../../../iam/authorize/context/sim-iam-auth-z-input.js";
import type { SimEventBusStore } from "../../bus/sim-event-bus-store.js";

/**
 * The resource policies sim IAM evaluates for a request naming a bus.
 *
 * A bus that is not there has none, and neither has a bus nobody granted on.
 */
export function simEventBusResourcePolicies(
  buses: SimEventBusStore,
  busArn: string,
): readonly SimIamResourcePolicyInput[] {
  const document = buses.all.find((bus) => bus.arn.value === busArn)?.policy
    .document;

  return document === undefined
    ? []
    : [{ document, policyName: "EventBusPolicy", resourceArn: busArn }];
}
