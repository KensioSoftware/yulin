import {
  CreateEventBusCommand,
  PutEventsCommand,
  PutPermissionCommand,
} from "@aws-sdk/client-eventbridge";
import {
  CreateLogGroupCommand,
  FilterLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  orderRuleFactory,
  putOrderEvent,
} from "../../../../test/eventbridge/order-rule.factory.js";
import { statesExecutionRoleFactory } from "../../../../test/stepfunctions/states-execution-role.factory.js";
import { SimAws } from "../../aws/sim-aws.js";
import { SimEventBridgeAccessDeniedException } from "../error/sim-event-bridge.error.js";

describe("Events sent to another event bus", () => {
  const senderAccount = "111111111111";
  const receiverAccount = "222222222222";
  const logGroupName = "/aws/events/orders";

  /**
   * An `audit` bus in one Account and Region, with a rule writing each order
   * event to a log group beside it.
   */
  async function auditBus(
    simAws: SimAws,
    accountId: string,
    regionName: "us-east-1" | "eu-west-2" = "us-east-1",
  ): Promise<{
    readonly arn: string;
    readonly received: () => Promise<string[]>;
  }> {
    const region = simAws.account(accountId).region(regionName);
    const scope = `${regionName}:${accountId}`;

    await region
      .eventBridge()
      .createEventBus(new CreateEventBusCommand({ Name: "audit" }));
    await region
      .logs()
      .createLogGroup(new CreateLogGroupCommand({ logGroupName }));
    await orderRuleFactory.make(
      {
        name: "audit-orders",
        eventBusName: "audit",
        target: {
          Id: "log",
          Arn: `arn:aws:logs:${scope}:log-group:${logGroupName}`,
        },
      },
      region.eventBridge(),
    );

    return {
      arn: `arn:aws:events:${scope}:event-bus/audit`,
      received: async () => {
        const { events = [] } = await region
          .logs()
          .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

        return events.map(({ message }) => message);
      },
    };
  }

  /** Let the sender's Account put events on the receiver's `audit` bus. */
  async function admitSender(simAws: SimAws): Promise<void> {
    await simAws
      .account(receiverAccount)
      .region("us-east-1")
      .eventBridge()
      .putPermission(
        new PutPermissionCommand({
          EventBusName: "audit",
          StatementId: "sender",
          Action: "events:PutEvents",
          Principal: senderAccount,
        }),
      );
  }

  it("forwards an event to a bus in the same Account", async () => {
    // Given a rule on the default bus whose target is another bus.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, simAws.defaultAccountId);

    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn } },
      simAws.eventBridge(),
    );

    // When an order is put on the default bus.
    const eventId = await putOrderEvent(
      simAws.eventBridge(),
      faker.string.uuid(),
    );

    await simAws.backgroundTasksComplete();

    // Then the other bus routed the same event, under the id it was put with.
    const [message, ...others] = await audit.received();

    assertArrayEmpty(others);
    assertStringIncludes(String(message), eventId);
  });

  it("forwards an event to a bus in another Region", async () => {
    // Given a rule whose target is a bus in another Region.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, simAws.defaultAccountId, "eu-west-2");

    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn } },
      simAws.eventBridge(),
    );

    // When an order is put.
    await putOrderEvent(simAws.eventBridge(), faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then the event still names the Region it was put in.
    const [message] = await audit.received();
    const event = JSON.parse(String(message)) as { region: string };

    assertIdentical(event.region, "us-east-1");
  });

  it("forwards an event to another Account whose bus policy admits it", async () => {
    // Given a bus in a second Account letting the first in.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, receiverAccount);
    const sender = simAws
      .account(senderAccount)
      .region("us-east-1")
      .eventBridge();

    await admitSender(simAws);
    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn } },
      sender,
    );

    // When an order is put in the first Account.
    await putOrderEvent(sender, faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then the second Account's rule ran, on an event naming the first.
    const [message] = await audit.received();
    const event = JSON.parse(String(message)) as { account: string };

    assertIdentical(event.account, senderAccount);
  });

  it("records a bus in another Account with no policy admitting the rule", async () => {
    // Given a bus in a second Account that lets nobody in.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, receiverAccount);
    const sender = simAws
      .account(senderAccount)
      .region("us-east-1")
      .eventBridge();

    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn } },
      sender,
    );

    // When an order is put in the first Account.
    await putOrderEvent(sender, faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then nothing arrived, and the failure says how to grant it.
    const [failure] = sender.deliveryFailures;

    assertArrayEmpty(await audit.received());
    assertNonNullable(failure);
    assertStringIncludes(failure.message, "PutPermission");
  });

  it("records a role that may not put events on the bus", async () => {
    // Given a target reached as a role allowed something else.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, simAws.defaultAccountId);
    const RoleArn = await statesExecutionRoleFactory.make(
      { trusts: "events.amazonaws.com" },
      simAws,
    );

    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn, RoleArn } },
      simAws.eventBridge(),
    );

    // When an order is put.
    await putOrderEvent(simAws.eventBridge(), faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then nothing arrived, and the failure names the action.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertArrayEmpty(await audit.received());
    assertNonNullable(failure);
    assertStringIncludes(failure.message, "events:PutEvents");
  });

  it("records a bus that is not there", async () => {
    // Given a target naming a bus nobody created.
    const simAws = new SimAws();

    await orderRuleFactory.make(
      {
        target: {
          Id: "audit",
          Arn: `arn:aws:events:us-east-1:${simAws.defaultAccountId}:event-bus/audit`,
        },
      },
      simAws.eventBridge(),
    );

    // When an order is put.
    await putOrderEvent(simAws.eventBridge(), faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then the failure says so.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertNonNullable(failure);
    assertStringIncludes(failure.message, "not a simulated event bus");
  });

  it("does not send a forwarded event on to a third bus", async () => {
    // Given a rule sending orders to the audit bus, and a rule there sending
    // them back.
    const simAws = new SimAws();
    const eventBridge = simAws.eventBridge();
    const audit = await auditBus(simAws, simAws.defaultAccountId);

    await orderRuleFactory.make(
      { target: { Id: "audit", Arn: audit.arn } },
      eventBridge,
    );
    await orderRuleFactory.make(
      {
        name: "back-again",
        eventBusName: "audit",
        target: {
          Id: "default",
          Arn: audit.arn.replace("/audit", "/default"),
        },
      },
      eventBridge,
    );

    // When an order is put.
    await putOrderEvent(eventBridge, faker.string.uuid());
    await simAws.backgroundTasksComplete();

    // Then it reached the audit bus once and went no further.
    const [failure, ...others] = eventBridge.deliveryFailures;

    assertArrayLength(await audit.received(), 1);
    assertArrayEmpty(others);
    assertNonNullable(failure);
    assertStringIncludes(failure.message, "does not forward it");
  });

  it("puts an entry on another Account's bus that admits the caller", async () => {
    // Given a bus in a second Account letting the first in.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, receiverAccount);
    const sender = simAws
      .account(senderAccount)
      .region("us-east-1")
      .eventBridge();

    await admitSender(simAws);

    // When the first Account puts an event naming the bus by ARN.
    const orderId = faker.string.uuid();

    await putOrderEvent(sender, orderId, audit.arn);
    await simAws.backgroundTasksComplete();

    // Then the event is on the other Account's bus, naming its sender.
    const [message] = await audit.received();
    const event = JSON.parse(String(message)) as { account: string };

    assertStringIncludes(String(message), orderId);
    assertIdentical(event.account, senderAccount);
  });

  it("refuses an entry for another Account's bus that admits nobody", async () => {
    // Given a bus in a second Account with no policy.
    const simAws = new SimAws();
    const audit = await auditBus(simAws, receiverAccount);
    const region = simAws.account(senderAccount).region("us-east-1");

    // When the first Account puts an event on it.
    const error = await assertThrowsErrorAsync(async () =>
      region.eventBridge().putEvents(
        new PutEventsCommand({
          Entries: [
            {
              EventBusName: audit.arn,
              Source: "orders.service",
              DetailType: "OrderPlaced",
              Detail: "{}",
            },
          ],
        }),
      ),
    );

    // Then the request is refused, naming the bus.
    assertInstanceOf(error, SimEventBridgeAccessDeniedException);
    assertStringIncludes(error.message, audit.arn);
    assertArrayEmpty(await audit.received());
  });
});
