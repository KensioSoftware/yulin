import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";

/**
 * What putting an event on a bus says about the event to IAM.
 *
 * A bus policy can admit an Account for one source or one detail type. An
 * entry missing either supplies no value for it.
 */
export function simEventBridgeEventConditions(event: {
  readonly source: string | undefined;
  readonly detailType: string | undefined;
}): SimIamConditions {
  return {
    ...(event.source !== undefined && { "events:source": event.source }),
    ...(event.detailType !== undefined && {
      "events:detail-type": event.detailType,
    }),
  };
}
