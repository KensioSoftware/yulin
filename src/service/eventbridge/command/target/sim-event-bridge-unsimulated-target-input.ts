import { SimEventBridgeUnsimulatedInputException } from "../../error/sim-event-bridge.error.js";
import type { SimEventBridgeTarget } from "./target.command.js";

/**
 * The per-service parameters of the target types this does not deliver to.
 *
 * A target ARN naming one of these services is already refused when the target
 * is added, so these only catch a request that named the parameters without
 * the matching ARN. They share one message, since there is one reason.
 */
const unsimulatedTargetTypes: readonly (readonly [
  (target: SimEventBridgeTarget) => unknown,
  string,
])[] = [
  [(target): unknown => target.BatchParameters, "Batch"],
  [(target): unknown => target.HttpParameters, "API destination"],
  [(target): unknown => target.RunCommandParameters, "Run Command"],
  [(target): unknown => target.RedshiftDataParameters, "Redshift Data"],
  [(target): unknown => target.SageMakerPipelineParameters, "SageMaker"],
  [(target): unknown => target.AppSyncParameters, "AppSync"],
];

/**
 * Refuse the target request inputs this simulation does not model.
 */
export function refuseUnsimulatedTargetInput(
  target: SimEventBridgeTarget,
): void {
  for (const [read, name] of unsimulatedTargetTypes) {
    if (read(target) !== undefined) {
      throw new SimEventBridgeUnsimulatedInputException(
        `${name} targets are not simulated`,
      );
    }
  }
}
