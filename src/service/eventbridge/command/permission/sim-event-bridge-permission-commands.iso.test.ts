import {
  CreateEventBusCommand,
  DescribeEventBusCommand,
  PutPermissionCommand,
  type PutPermissionCommandInput,
  RemovePermissionCommand,
} from "@aws-sdk/client-eventbridge";
import {
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertStringNotIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimEventBridgeAccessDeniedException,
  SimEventBridgePolicyLengthExceededException,
  SimEventBridgeResourceNotFoundException,
  SimEventBridgeValidationException,
} from "../../error/sim-event-bridge.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimEventBridge } from "../../sim-event-bridge.js";

describe("EventBridge bus permissions", () => {
  const busArn = "arn:aws:events:us-east-1:888888888888:event-bus/orders";

  /** A statement letting one Account put events, as PutPermission takes it. */
  const partnerGrant: PutPermissionCommandInput = {
    EventBusName: "orders",
    StatementId: "partner",
    Action: "events:PutEvents",
    Principal: "222222222222",
  };

  /** A simulated EventBridge with an `orders` bus. */
  async function ordersBus(simAws = new SimAws()): Promise<SimEventBridge> {
    await simAws
      .eventBridge()
      .createEventBus(new CreateEventBusCommand({ Name: "orders" }));

    return simAws.eventBridge();
  }

  /** The policy DescribeEventBus reports. */
  async function policyOf(
    eventBridge: SimEventBridge,
  ): Promise<string | undefined> {
    const described = await eventBridge.describeEventBus(
      new DescribeEventBusCommand({ Name: "orders" }),
    );

    return described.Policy;
  }

  it("reports the statement a grant to one Account adds", async () => {
    // Given a bus with no policy.
    const eventBridge = await ordersBus();

    assertUndefined(await policyOf(eventBridge));

    // When one Account is let in.
    await eventBridge.putPermission(new PutPermissionCommand(partnerGrant));

    // Then the policy holds one statement for that Account and this bus.
    const policy = String(await policyOf(eventBridge));

    assertObjectEquals(JSON.parse(policy) as object, {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "partner",
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::222222222222:root" },
          Action: "events:PutEvents",
          Resource: busArn,
        },
      ],
    });
  });

  it("replaces the statement of the same id and keeps the others", async () => {
    // Given two grants.
    const eventBridge = await ordersBus();

    await eventBridge.putPermission(new PutPermissionCommand(partnerGrant));
    await eventBridge.putPermission(
      new PutPermissionCommand({
        ...partnerGrant,
        StatementId: "audit",
        Principal: "333333333333",
      }),
    );

    // When the first is put again for everyone in an organization.
    await eventBridge.putPermission(
      new PutPermissionCommand({
        ...partnerGrant,
        Principal: "*",
        Condition: {
          Type: "StringEquals",
          Key: "aws:PrincipalOrgID",
          Value: "o-1234567890",
        },
      }),
    );

    // Then the Account it named is gone, and the other grant is there.
    const policy = String(await policyOf(eventBridge));

    assertStringNotIncludes(policy, "222222222222");
    assertStringIncludes(policy, "333333333333");
    assertStringIncludes(policy, "o-1234567890");
  });

  it("takes statements away one at a time or all at once", async () => {
    // Given a bus with two grants.
    const eventBridge = await ordersBus();

    await eventBridge.putPermission(new PutPermissionCommand(partnerGrant));
    await eventBridge.putPermission(
      new PutPermissionCommand({
        ...partnerGrant,
        StatementId: "audit",
        Principal: "333333333333",
      }),
    );

    // When one is removed.
    await eventBridge.removePermission(
      new RemovePermissionCommand({
        EventBusName: "orders",
        StatementId: "partner",
      }),
    );

    // Then the other stays.
    assertStringIncludes(String(await policyOf(eventBridge)), "333333333333");

    // When all of them are removed.
    await eventBridge.removePermission(
      new RemovePermissionCommand({
        EventBusName: "orders",
        RemoveAllPermissions: true,
      }),
    );

    // Then the bus has no policy.
    assertUndefined(await policyOf(eventBridge));
  });

  it("leaves no policy behind the last statement", async () => {
    // Given a bus with one grant.
    const eventBridge = await ordersBus();

    await eventBridge.putPermission(new PutPermissionCommand(partnerGrant));

    // When it is removed.
    await eventBridge.removePermission(
      new RemovePermissionCommand({
        EventBusName: "orders",
        StatementId: "partner",
      }),
    );

    // Then the bus has no policy.
    assertUndefined(await policyOf(eventBridge));
  });

  it("refuses to remove a statement the bus does not have", async () => {
    // Given a bus with no policy.
    const eventBridge = await ordersBus();

    // When a statement is removed by id, and when none is named.
    const missing = await assertThrowsErrorAsync(async () =>
      eventBridge.removePermission(
        new RemovePermissionCommand({
          EventBusName: "orders",
          StatementId: "partner",
        }),
      ),
    );
    const malformed = await assertThrowsErrorAsync(async () =>
      eventBridge.removePermission(
        new RemovePermissionCommand({
          EventBusName: "orders",
          StatementId: "not an id",
        }),
      ),
    );
    const unnamed = await assertThrowsErrorAsync(async () =>
      eventBridge.removePermission(
        new RemovePermissionCommand({ EventBusName: "orders" }),
      ),
    );

    // Then the first is not found and the others are not requests.
    assertInstanceOf(missing, SimEventBridgeResourceNotFoundException);
    assertInstanceOf(malformed, SimEventBridgeValidationException);
    assertInstanceOf(unnamed, SimEventBridgeValidationException);
  });

  it("refuses a statement AWS would not take", async () => {
    // Given a bus, and grants each wrong in one part.
    const eventBridge = await ordersBus();
    const cases: readonly (readonly [
      Partial<PutPermissionCommandInput>,
      string,
    ])[] = [
      [{ StatementId: "not an id" }, "StatementId"],
      [{ Principal: "arn:aws:iam::222222222222:root" }, "Principal"],
      [{ Action: "events:PutRule" }, "Action"],
      [
        {
          Condition: {
            Type: "StringLike",
            Key: "aws:PrincipalOrgID",
            Value: "o-*",
          },
        },
        "Condition",
      ],
      [{ Policy: "not json" }, "Policy"],
      [
        {
          Policy: JSON.stringify({
            Statement: {
              Effect: "Allow",
              Action: "events:PutEvents",
              Resource: busArn,
            },
          }),
        },
        "Principal",
      ],
    ];

    for (const [change, named] of cases) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await assertThrowsErrorAsync(async () =>
        eventBridge.putPermission(
          new PutPermissionCommand({ ...partnerGrant, ...change }),
        ),
      );

      // Then each refusal names the part.
      assertInstanceOf(error, SimEventBridgeValidationException);
      assertStringIncludes(error.message, named);
    }
  });

  it("refuses a policy over the size a bus takes", async () => {
    // Given a policy naming enough Accounts to pass 10,240 bytes.
    const eventBridge = await ordersBus();
    const accounts = Array.from({ length: 400 }, (_, index) =>
      String(100_000_000_000 + index),
    );

    const Policy = JSON.stringify({
      Version: "2012-10-17",
      Statement: accounts.map((AWS) => ({
        Effect: "Allow",
        Principal: { AWS },
        Action: "events:PutEvents",
        Resource: busArn,
      })),
    });

    // When it is put on the bus.
    const error = await assertThrowsErrorAsync(async () =>
      eventBridge.putPermission(
        new PutPermissionCommand({ EventBusName: "orders", Policy }),
      ),
    );

    // Then it is refused, and the bus still has no policy.
    assertInstanceOf(error, SimEventBridgePolicyLengthExceededException);
    assertIdentical(error.name, "PolicyLengthExceededException");
    assertUndefined(await policyOf(eventBridge));
  });

  it("refuses a caller with no permission to change the policy", async () => {
    // Given a role that may only put events.
    const simAws = new SimAws();
    const eventBridge = await ordersBus(simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["events:PutEvents"] },
      simAws,
    );

    // When it grants another Account access.
    const error = await assertThrowsErrorAsync(async () =>
      eventBridge.putPermission(new PutPermissionCommand(partnerGrant), {
        caller: { kind: "arn", arn: role.Arn },
      }),
    );

    // Then the refusal names the action it is missing.
    assertInstanceOf(error, SimEventBridgeAccessDeniedException);
    assertStringIncludes(error.message, "events:PutPermission");
  });
});
