import {
  assertArrayEquals,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEventBusPolicyStatements } from "../bus/sim-event-bus-policy.js";

describe("EventBridge CloudFormation bus policies", () => {
  const ordersBus = {
    Type: "AWS::Events::EventBus",
    Properties: { Name: "orders" },
  };

  /** Deploy Resources as one stack. */
  async function deploy(
    simAws: SimAws,
    Resources: SimCfnTemplateValueRecord,
    caller?: SimAwsCaller,
  ): Promise<SimCfnDeployedStack> {
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: { Resources },
      caller,
    });

    await stack.waitForDeployComplete();

    return stack;
  }

  /** The ids of the statements on the `orders` bus. */
  function statementIds(simAws: SimAws): readonly string[] {
    return simEventBusPolicyStatements(
      simAws.eventBridge().findEventBus("orders")?.policy.document,
    )
      .map(({ Sid }) => String(Sid))
      .toSorted((a, b) => a.localeCompare(b));
  }

  /** What a CDK `bus.grantPutEventsTo` or an L1 policy synthesizes. */
  function busPolicy(
    StatementId: string,
    properties: SimCfnTemplateValueRecord,
  ): SimCfnTemplateValueRecord {
    return {
      Type: "AWS::Events::EventBusPolicy",
      Properties: {
        EventBusName: { Ref: "OrdersBus" },
        StatementId,
        ...properties,
      },
    };
  }

  it("builds one policy out of several policy Resources", async () => {
    // Given one Resource with a whole statement and one in the older form.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      OrdersBus: ordersBus,
      Partner: busPolicy("partner", {
        Statement: {
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::222222222222:root" },
          Action: "events:PutEvents",
          Resource: { "Fn::GetAtt": ["OrdersBus", "Arn"] },
        },
      }),
      Audit: busPolicy("audit", {
        Action: "events:PutEvents",
        Principal: "333333333333",
      }),
    });

    // Then the bus has both statements.
    assertArrayEquals(statementIds(simAws), ["audit", "partner"]);

    // When the stack is deleted.
    await stack.teardown();

    // Then the bus went with it.
    assertUndefined(simAws.eventBridge().findEventBus("orders"));
  });

  it("takes only its own statement off a bus it did not create", async () => {
    // Given a bus with a statement of its own, and a stack adding another.
    const simAws = new SimAws();
    const eventBridge = simAws.eventBridge();

    await eventBridge.createEventBus({ input: { Name: "orders" } });
    await eventBridge.putPermission({
      input: {
        EventBusName: "orders",
        StatementId: "existing",
        Action: "events:PutEvents",
        Principal: "222222222222",
      },
    });

    const stack = await deploy(simAws, {
      Audit: busPolicy("audit", {
        EventBusName: "orders",
        Action: "events:PutEvents",
        Principal: "333333333333",
      }),
    });

    assertArrayEquals(statementIds(simAws), ["audit", "existing"]);

    // When the stack is deleted.
    await stack.teardown();

    // Then the statement the stack did not add is still there.
    assertArrayEquals(statementIds(simAws), ["existing"]);
  });

  it("deletes a stack whose statement is already gone", async () => {
    // Given a deployed statement that something else then removed.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      Audit: busPolicy("audit", {
        EventBusName: "default",
        Action: "events:PutEvents",
        Principal: "333333333333",
      }),
    });

    await simAws
      .eventBridge()
      .removePermission({ input: { RemoveAllPermissions: true } });

    // When the stack is deleted.
    await stack.teardown();

    // Then the default bus is left with no policy.
    assertUndefined(
      simAws.eventBridge().findEventBus("default")?.policy.document,
    );
  });

  it("puts a bus's own Policy on it and records what it leaves out", async () => {
    // Given a bus carrying a policy, and a key it is encrypted with.
    const simAws = new SimAws();
    const Policy = {
      Version: "2012-10-17",
      Statement: [
        {
          Sid: "partner",
          Effect: "Allow",
          Principal: { AWS: "arn:aws:iam::222222222222:root" },
          Action: "events:PutEvents",
          Resource: "arn:aws:events:us-east-1:888888888888:event-bus/orders",
        },
      ],
    };
    const stack = await deploy(simAws, {
      OrdersBus: {
        ...ordersBus,
        Properties: {
          Name: "orders",
          Policy,
          KmsKeyIdentifier: "alias/orders",
        },
      },
    });

    // Then the bus has the policy, and the key is recorded.
    assertObjectEquals(
      { ...simAws.eventBridge().findEventBus("orders")?.policy.document },
      Policy,
    );
    assertArrayEquals(
      (stack.getResource("OrdersBus")?.ignoredProperties ?? []).map(
        ({ path }) => path,
      ),
      ["KmsKeyIdentifier"],
    );
  });

  it("refuses a policy Resource naming no statement", async () => {
    // Given a policy with no StatementId, which CloudFormation requires.
    const error = await assertThrowsErrorAsync(async () =>
      deploy(new SimAws(), {
        Audit: {
          Type: "AWS::Events::EventBusPolicy",
          Properties: { Action: "events:PutEvents", Principal: "*" },
        },
      }),
    );

    // Then the deployment fails naming the Resource.
    assertStringIncludes(error.message, "Audit");
    assertStringIncludes(error.message, "StatementId is required");
  });

  it("keeps a statement added while a policy Resource deploys", async () => {
    // Given a bus, and a stack putting a whole statement on it.
    const simAws = new SimAws();
    const eventBridge = simAws.eventBridge();
    const statement = {
      Effect: "Allow",
      Principal: "*",
      Action: "events:PutEvents",
      Resource: "arn:aws:events:us-east-1:888888888888:event-bus/orders",
    };

    await eventBridge.createEventBus({ input: { Name: "orders" } });

    // When two statements go on at once.
    await Promise.all(
      ["partner", "audit"].map(async (statementId) =>
        eventBridge.putPolicyStatement({
          busName: "orders",
          statementId,
          statement,
        }),
      ),
    );

    // Then the bus has both.
    assertArrayEquals(statementIds(simAws), ["audit", "partner"]);
  });

  /** Deploy a bus with its own policy, as a role allowed these actions. */
  async function refusedBus(
    simAws: SimAws,
    actions: readonly string[],
    statement: SimCfnTemplateValueRecord,
  ): Promise<Error> {
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["cloudformation:*", ...actions], resource: "*" },
      simAws,
    );

    return await assertThrowsErrorAsync(async () =>
      deploy(
        simAws,
        {
          OrdersBus: {
            ...ordersBus,
            Properties: {
              Name: "orders",
              Policy: {
                Statement: [
                  {
                    Effect: "Allow",
                    Action: "events:PutEvents",
                    Resource: "*",
                    ...statement,
                  },
                ],
              },
            },
          },
        },
        { kind: "arn", arn: role.Arn },
      ),
    );
  }

  it("creates no bus for a Policy no bus would take", async () => {
    // Given a policy naming nobody, and a caller that may not delete a bus.
    const simAws = new SimAws();
    const error = await refusedBus(
      simAws,
      ["events:CreateEventBus", "events:PutPermission"],
      {},
    );

    // Then the deployment says why, and there is no bus.
    assertStringIncludes(error.message, "Principal");
    assertUndefined(simAws.eventBridge().findEventBus("orders"));
  });

  it("deletes a bus whose Policy the caller may not put on it", async () => {
    // Given a policy a bus takes, and a caller that may not change policies.
    const simAws = new SimAws();
    const error = await refusedBus(
      simAws,
      ["events:CreateEventBus", "events:DeleteEventBus"],
      { Principal: "*" },
    );

    // Then the deployment names the missing action, and the bus is gone.
    assertStringIncludes(error.message, "events:PutPermission");
    assertUndefined(simAws.eventBridge().findEventBus("orders"));
  });
});
