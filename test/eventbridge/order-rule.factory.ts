import {
  PutEventsCommand,
  PutRuleCommand,
  PutTargetsCommand,
  type Target,
} from "@aws-sdk/client-eventbridge";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimEventBridge } from "../../src/service/eventbridge/sim-event-bridge.js";

/**
 * What a test asks for when it wants a rule on the order events.
 */
export interface OrderRuleInput {
  readonly name: string;
  readonly eventBusName: string;
  readonly target: Target;
}

/**
 * Creates a rule matching every order event, with one target on it.
 *
 * ```typescript
 * await orderRuleFactory.make({ target: { Arn: queueArn } }, eventBridge);
 * ```
 */
export const orderRuleFactory = new AsyncMappedFactory<
  OrderRuleInput,
  string,
  SimEventBridge
>(
  () => ({
    name: "orders",
    eventBusName: "default",
    target: { Id: "target", Arn: "" },
  }),
  async ({ name, eventBusName, target }, eventBridge) => {
    const rule = await eventBridge.putRule(
      new PutRuleCommand({
        Name: name,
        EventBusName: eventBusName,
        EventPattern: JSON.stringify({ source: ["orders.service"] }),
      }),
    );

    await eventBridge.putTargets(
      new PutTargetsCommand({
        Rule: name,
        EventBusName: eventBusName,
        Targets: [target],
      }),
    );

    return String(rule.RuleArn);
  },
);

/**
 * Put one order event on a bus.
 */
export async function putOrderEvent(
  eventBridge: SimEventBridge,
  orderId: string,
  eventBusName = "default",
): Promise<string> {
  const put = await eventBridge.putEvents(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: eventBusName,
          Source: "orders.service",
          DetailType: "OrderPlaced",
          Detail: JSON.stringify({ orderId, items: [{ sku: "a" }, {}] }),
        },
      ],
    }),
  );

  return String(put.Entries?.[0]?.EventId);
}
