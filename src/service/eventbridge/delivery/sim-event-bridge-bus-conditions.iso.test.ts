import {
  CreateEventBusCommand,
  PutEventsCommand,
  PutPermissionCommand,
} from "@aws-sdk/client-eventbridge";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  orderRuleFactory,
  putOrderEvent,
} from "../../../../test/eventbridge/order-rule.factory.js";
import { SimAws } from "../../aws/sim-aws.js";
import {
  SimEventBridgeAccessDeniedException,
  SimEventBridgeValidationException,
} from "../error/sim-event-bridge.error.js";
import type { SimEventBridge } from "../sim-event-bridge.js";

describe("Conditions of an event bus policy", () => {
  const senderAccount = "111111111111";
  const auditArn = "arn:aws:events:us-east-1:222222222222:event-bus/audit";

  interface Accounts {
    readonly simAws: SimAws;
    readonly sender: SimEventBridge;
    readonly receiver: SimEventBridge;
  }

  /**
   * Two Accounts, the second with an `audit` bus admitting the first where a
   * condition holds.
   */
  async function admittedWhere(
    StringEquals: Readonly<Record<string, string>>,
  ): Promise<Accounts> {
    const simAws = new SimAws();
    const [sender, receiver] = [senderAccount, "222222222222"].map((id) =>
      simAws.account(id).region("us-east-1").eventBridge(),
    ) as [SimEventBridge, SimEventBridge];

    await receiver.createEventBus(new CreateEventBusCommand({ Name: "audit" }));
    await receiver.putPermission(
      new PutPermissionCommand({
        EventBusName: "audit",
        Policy: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { AWS: `arn:aws:iam::${senderAccount}:root` },
            Action: "events:PutEvents",
            Resource: auditArn,
            Condition: { StringEquals },
          },
        }),
      }),
    );

    return { simAws, sender, receiver };
  }

  it("admits an entry by its source and detail type", async () => {
    // Given a bus taking one kind of event from another Account.
    const { sender, receiver } = await admittedWhere({
      "events:source": "orders.service",
      "events:detail-type": "OrderPlaced",
    });

    // When an event of that kind is put, and one from another source.
    await putOrderEvent(sender, faker.string.uuid(), auditArn);

    const error = await assertThrowsErrorAsync(async () =>
      sender.putEvents(
        new PutEventsCommand({
          Entries: [
            {
              EventBusName: auditArn,
              Source: "billing.service",
              DetailType: "OrderPlaced",
              Detail: "{}",
            },
          ],
        }),
      ),
    );

    // Then only the first is on the bus.
    assertInstanceOf(error, SimEventBridgeAccessDeniedException);
    assertArrayLength(receiver.eventsOn("audit"), 1);
  });

  it("admits a forwarded event by the rule that sent it", async () => {
    // Given a bus taking events from one rule of another Account.
    const { simAws, sender, receiver } = await admittedWhere({
      "aws:SourceArn": `arn:aws:events:us-east-1:${senderAccount}:rule/orders`,
      "aws:SourceAccount": senderAccount,
      "events:source": "orders.service",
    });

    // When that rule and another both forward an order.
    for (const name of ["orders", "other-orders"]) {
      // oxlint-disable-next-line no-await-in-loop
      await orderRuleFactory.make(
        { name, target: { Id: "audit", Arn: auditArn } },
        sender,
      );
    }

    await putOrderEvent(sender, faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then one arrived, and the other rule's delivery failed.
    assertArrayLength(receiver.eventsOn("audit"), 1);
    assertArrayLength(sender.deliveryFailures, 1);
  });

  it("refuses an entry for another Account's partner bus", async () => {
    // Given an entry naming a partner event bus in another Account.
    const sender = new SimAws()
      .account(senderAccount)
      .region("us-east-1")
      .eventBridge();

    // When it is put.
    const error = await assertThrowsErrorAsync(async () =>
      putOrderEvent(
        sender,
        faker.string.uuid(),
        auditArn.replace("audit", "aws.partner/example.com/orders"),
      ),
    );

    // Then it is refused, as one in the sender's own Account is.
    assertInstanceOf(error, SimEventBridgeValidationException);
  });
});
