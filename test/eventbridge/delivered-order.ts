import type { Target } from "@aws-sdk/client-eventbridge";
import { faker } from "@faker-js/faker";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { statesExecutionRoleFactory } from "../stepfunctions/states-execution-role.factory.js";
import { orderRuleFactory, putOrderEvent } from "./order-rule.factory.js";

/** A role EventBridge may assume, allowed the actions given on anything. */
export async function eventsRole(
  simAws: SimAws,
  ...actions: readonly string[]
): Promise<string> {
  return await statesExecutionRoleFactory.make(
    {
      roleName: "EventsRole",
      trusts: "events.amazonaws.com",
      statements: actions.map((action) => ({
        Effect: "Allow",
        Action: action,
        Resource: "*",
      })),
    },
    simAws,
  );
}

/** Send one order event through a rule to the target given. */
export async function deliverOrder(
  simAws: SimAws,
  target: Omit<Target, "Id">,
): Promise<string> {
  const orderId = faker.string.uuid();

  await orderRuleFactory.make(
    { target: { Id: "target", ...target } },
    simAws.eventBridge(),
  );
  await putOrderEvent(simAws.eventBridge(), orderId);
  await simAws.backgroundTasksComplete();

  return orderId;
}
