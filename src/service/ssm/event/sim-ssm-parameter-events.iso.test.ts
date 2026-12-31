import {
  DeleteParameterCommand,
  LabelParameterVersionCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simSsmParameterFactory } from "../parameter/sim-ssm-parameter.factory.js";
import { SimSsm } from "../sim-ssm.js";

describe("SSM Parameter Store events", () => {
  it("puts an event on the default bus for each change", async () => {
    // Given a simulated AWS.
    const simAws = new SimAws();

    // When a parameter is created, overwritten, labelled and deleted.
    const parameter = await simSsmParameterFactory.make(
      { Description: "The database host" },
      simAws,
    );
    await simSsmParameterFactory.make({ Overwrite: true }, simAws);
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: "/myapp/db-host",
        Labels: ["release"],
      }),
    );
    await simAws
      .ssm()
      .deleteParameter(new DeleteParameterCommand({ Name: "/myapp/db-host" }));
    await simAws.backgroundTasksComplete();

    // Then the bus received the event AWS documents for each, in order.
    const events = simAws.eventBridge().eventsOn("default");
    assertArrayEquals(
      events.map((event) => event.detail["operation"]),
      ["Create", "Update", "LabelParameterVersion", "Delete"],
    );
    const [created] = events;
    assertNonNullable(created);
    assertNonNullable(parameter);
    assertIdentical(created.source, "aws.ssm");
    assertIdentical(created.detailType, "Parameter Store Change");
    assertArrayEquals(created.resources, [parameter.arn.value]);
    assertObjectEquals(created.detail, {
      operation: "Create",
      name: "/myapp/db-host",
      type: "String",
      description: "The database host",
    });
  });

  it("reaches the bus where no principal of the Account may", async () => {
    // Given an organization denying every principal of its Accounts PutEvents.
    const simAws = new SimAws();
    simAws.organizations().attachServiceControlPolicy(simAws.defaultAccountId, {
      Version: "2012-10-17",
      Statement: {
        Effect: "Deny",
        Action: "events:PutEvents",
        Resource: "*",
      },
    });

    // When a parameter is written.
    await simSsmParameterFactory.make({}, simAws);
    await simAws.backgroundTasksComplete();

    // Then the event still arrives, because Systems Manager put it there.
    assertArrayLength(simAws.eventBridge().eventsOn("default"), 1);
  });

  it("has nowhere to send events when it stands alone", async () => {
    // Given a simulated SSM belonging to no simulated AWS.
    const simSsm = new SimSsm();

    // When a parameter is written.
    const put = await simSsm.putParameter({
      input: { Name: "/myapp/db-host", Type: "String", Value: "db.internal" },
    });

    // Then the write succeeds.
    assertIdentical(put.Version, 1);
  });
});
