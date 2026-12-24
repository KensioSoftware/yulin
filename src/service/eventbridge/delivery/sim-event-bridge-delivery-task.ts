import { SimEcsTargetRun } from "../../ecs/target/sim-ecs-target-run.js";
import { assertDefined } from "../../../util/type-guard/defined.js";
import { simEventTargetTask } from "../target/sim-event-target-ecs.js";
import type { SimEventBridgeAssumedDelivery } from "./sim-event-bridge-delivery.js";
import { simEventBridgeDeliveryText } from "./sim-event-bridge-delivery-input.js";

/**
 * Run the ECS task a target describes, as the target's role.
 *
 * Nothing receives the event here. What the container reads comes from the
 * target's input, as the task's overrides.
 */
export async function deliverToTask(
  delivery: SimEventBridgeAssumedDelivery,
): Promise<void> {
  const { request, scope, caller } = delivery;
  const { arn, declared } = request.target;

  assertDefined(caller, "An ECS target is always reached as a role");

  await new SimEcsTargetRun({ scope }).run({
    cluster: arn.value,
    task: simEventTargetTask(declared, simEventBridgeDeliveryText(request)),
    caller,
  });
}
