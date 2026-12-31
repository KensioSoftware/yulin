import type { SimArn } from "../../aws/arn.js";

/**
 * One event ECS sends to the default event bus.
 */
export interface SimEcsEvent {
  readonly detailType: string;
  readonly resources: readonly SimArn[];
  readonly time: Date;
  readonly detail: object;
}

/**
 * Where simulated ECS sends its events.
 */
export interface SimEcsEventBus {
  send(event: SimEcsEvent): Promise<void>;
}

/**
 * The event bus of simulated ECS built without a SimAws around it, which has
 * no EventBridge to send anything to.
 */
export class SimEcsUnreachableEventBus implements SimEcsEventBus {
  // oxlint-disable-next-line no-empty-function -- there is no bus to send to
  async send(): Promise<void> {}
}
