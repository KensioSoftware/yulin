import {
  assertIdentical,
  assertNotEqual,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { TemporaryDirectory } from "../../../util/filesystem/temporary-directory.js";
import { jsonStringify } from "../../../util/type-guard/json.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimCfnTemplateValue } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import type { SimEcsService } from "../service/sim-ecs-service.js";
import {
  simEcsFargateSettings,
  simEcsRegisteredTaskDefinitionFactory,
} from "../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("What a stack update leaves an AWS::ECS::Service with", () => {
  type Properties = Readonly<Record<string, SimCfnTemplateValue>>;

  const orders = [{ Key: "team", Value: "orders" }];

  const templateWith = (properties: Properties) => ({
    Resources: {
      Service: {
        Type: "AWS::ECS::Service",
        Properties: {
          ServiceName: "checkout",
          TaskDefinition: "checkout",
          DesiredCount: 1,
          ...properties,
        },
      },
    },
  });

  /**
   * A stack holding one service, with a cluster and definition beside it.
   */
  async function givenADeployedService(
    simAws: SimAws,
    properties: Properties,
    settings = {},
  ): Promise<SimEcsService> {
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({ settings }, simAws);
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: templateWith(properties),
    });
    await stack.waitForDeployComplete();
    await simAws.backgroundTasksComplete();

    return simAws.ecs().service("checkout");
  }

  /**
   * Apply a changed template, as the caller given.
   */
  async function updateTo(
    simAws: SimAws,
    properties: Properties,
    caller?: SimAwsCaller,
  ): Promise<void> {
    const directory = new TemporaryDirectory();
    await directory.writeFile(
      "orders.template.json",
      jsonStringify(templateWith(properties)),
    );
    const templatePath = directory.join("orders.template.json");
    await simAws
      .cloudFormation()
      .updateTemplateFile({ stackName: "orders", templatePath, caller });
    await simAws.backgroundTasksComplete();
  }

  it("keeps the tags it had when the update is refused", async () => {
    // Given a deployed service with a tag.
    const simAws = new SimAws();
    const service = await givenADeployedService(simAws, { Tags: orders });

    // When a template changes the tag along with a setting that is not one.
    const error = await assertThrowsErrorAsync(async () => {
      await updateTo(simAws, {
        Tags: [{ Key: "team", Value: "billing" }],
        PropagateTags: "EVERYTHING",
      });
    });

    // Then neither change was made.
    assertStringIncludes(error.message, "EVERYTHING");
    assertObjectEquals(service.tags.toRecord(), { team: "orders" });
  });

  it.each<[string, Properties, string]>([
    ["add a tag", { Tags: [...orders, { Key: "tier" }] }, "ecs:TagResource"],
    ["take a tag off", {}, "ecs:UntagResource"],
  ])("needs its caller allowed to %s", async (_name, properties, action) => {
    // Given a tagged service, and a Role that may update services.
    const simAws = new SimAws();
    const service = await givenADeployedService(simAws, { Tags: orders });
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ecs:UpdateService"] },
      simAws,
    );

    // When it updates the stack with a template that changes the tags.
    const error = await assertThrowsErrorAsync(async () => {
      await updateTo(simAws, properties, { kind: "arn", arn: role.Arn });
    });

    // Then it is refused for the tag, and the service has what it had.
    assertStringIncludes(error.message, action);
    assertObjectEquals(service.tags.toRecord(), { team: "orders" });
  });

  it("updates without a tag permission when no tag changes", async () => {
    // Given a tagged service, and a Role that may update services.
    const simAws = new SimAws();
    const service = await givenADeployedService(simAws, { Tags: orders });
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ecs:UpdateService"],
      },
      simAws,
    );

    // When it scales the service, leaving the tags as they were.
    await updateTo(
      simAws,
      { Tags: orders, DesiredCount: 2 },
      { kind: "arn", arn: role.Arn },
    );

    // Then the service is scaled.
    assertIdentical(service.desiredCount, 2);
  });

  it("goes back to the latest platform version", async () => {
    // Given a service on a platform version of its own.
    const simAws = new SimAws();
    const launch = {
      LaunchType: "FARGATE",
      NetworkConfiguration: { AwsvpcConfiguration: { Subnets: ["subnet-1"] } },
    };
    const service = await givenADeployedService(
      simAws,
      { ...launch, PlatformVersion: "1.3.0" },
      simEcsFargateSettings,
    );
    const { deploymentId } = service;

    // When a template no longer names one.
    await updateTo(simAws, launch);

    // Then the service is on the latest, through a new deployment.
    assertIdentical(service.toOutput().platformVersion, "LATEST");
    assertNotEqual(service.deploymentId, deploymentId);
  });

  it("lets go of a network its new task definition has no use for", async () => {
    // Given a service with a network, and another family on no network mode.
    const simAws = new SimAws();
    const service = await givenADeployedService(
      simAws,
      {
        NetworkConfiguration: {
          AwsvpcConfiguration: { Subnets: ["subnet-1"] },
        },
      },
      simEcsFargateSettings,
    );
    await simEcsRegisteredTaskDefinitionFactory.make(
      { family: "bridge" },
      simAws,
    );

    // When a template moves to that family and drops the network.
    await updateTo(simAws, { TaskDefinition: "bridge" });

    // Then the service has moved, and names no network.
    const { networkConfiguration } = service.toOutput();

    assertStringIncludes(service.taskDefinitionArn, "bridge:1");
    assertUndefined(networkConfiguration?.awsvpcConfiguration);
  });
});
