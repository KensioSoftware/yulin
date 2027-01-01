import { UpdateStackCommand } from "@aws-sdk/client-cloudformation";
import { ListTasksCommand } from "@aws-sdk/client-ecs";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertObjectEquals,
  assertObjectMatches,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { jsonStringify } from "../../../util/type-guard/json.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValue } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import type { CfnTemplateBodyRecord } from "../../cloudformation/template/sim-cfn-template.js";

const imageUri = "example.dkr.ecr.eu-west-2.amazonaws.com/orders-worker";

/**
 * The stack a test updates, with the two things an update changes left open.
 */
function ordersTemplate(properties: {
  readonly desiredCount: number;
  readonly imageTag: string;
  readonly service?: Readonly<Record<string, SimCfnTemplateValue>>;
}): CfnTemplateBodyRecord {
  return {
    Resources: {
      OrdersCluster: {
        Type: "AWS::ECS::Cluster",
        Properties: { ClusterName: "orders" },
      },
      WorkerTaskDefinition: {
        Type: "AWS::ECS::TaskDefinition",
        Properties: {
          Family: "orders-worker",
          ContainerDefinitions: [
            { Name: "app", Image: `${imageUri}:${properties.imageTag}` },
          ],
        },
      },
      WorkerService: {
        Type: "AWS::ECS::Service",
        Properties: {
          ServiceName: "orders-worker",
          Cluster: { Ref: "OrdersCluster" },
          TaskDefinition: { Ref: "WorkerTaskDefinition" },
          DesiredCount: properties.desiredCount,
          ...properties.service,
        },
      },
    },
  };
}

/**
 * Deploy the stack every test here starts from, keeping one task running.
 */
async function deployedOrdersStack(simAws: SimAws): Promise<void> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "orders-stack",
    template: ordersTemplate({ desiredCount: 1, imageTag: "1" }),
  });

  await stack.waitForDeployComplete();
  await simAws.backgroundTasksComplete();
}

/**
 * Apply a changed template to the stack, as an SDK caller updates one.
 */
async function updateOrdersStack(
  simAws: SimAws,
  template: CfnTemplateBodyRecord,
): Promise<void> {
  const cloudFormation = simAws.cloudFormation();

  await cloudFormation.updateStack(
    new UpdateStackCommand({
      StackName: "orders-stack",
      TemplateBody: jsonStringify(template),
    }),
  );
  await cloudFormation.waitForStackUpdateComplete("orders-stack");
  await simAws.backgroundTasksComplete();
}

describe("An AWS::ECS::Service a stack update changes", () => {
  it("keeps the number of tasks the new template asks for", async () => {
    // Given a deployed service keeping one task running.
    const simAws = new SimAws();
    await deployedOrdersStack(simAws);
    const deployed = simAws.ecs().service("orders-worker", "orders");
    const [running] = deployed.tasks.running();

    // When the stack is updated with a higher desired count.
    await updateOrdersStack(
      simAws,
      ordersTemplate({ desiredCount: 3, imageTag: "1" }),
    );

    // Then the service is keeping that many tasks running, and it is still the
    // service that was deployed.
    const service = simAws.ecs().service("orders-worker", "orders");

    assertIdentical(service, deployed);
    assertIdentical(service.tasks.running()[0], running);
    assertIdentical(service.desiredCount, 3);

    const listed = await simAws.ecs().listTasks(
      new ListTasksCommand({
        cluster: "orders",
        serviceName: "orders-worker",
      }),
    );

    assertArrayLength(listed.taskArns, 3);
  });

  it("moves onto the revision the new template registers", async () => {
    // Given a deployed service running revision one of its family.
    const simAws = new SimAws();
    await deployedOrdersStack(simAws);

    assertIdentical(
      simAws.ecs().service("orders-worker", "orders").taskDefinitionArn,
      simAws.ecs().taskDefinition("orders-worker:1").taskDefinitionArn,
    );

    // When the stack is updated with a changed container image, which
    // registers a new revision.
    await updateOrdersStack(
      simAws,
      ordersTemplate({ desiredCount: 1, imageTag: "2" }),
    );

    // Then the service runs the revision the update registered, and the tasks
    // it is keeping are running that one.
    const service = simAws.ecs().service("orders-worker", "orders");
    const secondRevision = simAws
      .ecs()
      .taskDefinition("orders-worker").taskDefinitionArn;

    assertIdentical(simAws.ecs().taskDefinition("orders-worker").revision, 2);
    assertIdentical(service.taskDefinitionArn, secondRevision);

    const listed = await simAws.ecs().listTasks(
      new ListTasksCommand({
        cluster: "orders",
        serviceName: "orders-worker",
        family: "orders-worker",
      }),
    );

    assertArrayLength(listed.taskArns, 1);
    assertIdentical(service.desiredCount, 1);

    // And the revision it was running is the one the update deregistered.
    assertFalse(simAws.ecs().taskDefinition("orders-worker:1").isActive());
  });

  it("takes a service's tags and tag settings from the new template", async () => {
    // Given a deployed service with a tag and a way of passing it on.
    const simAws = new SimAws();
    await deployedOrdersStack(simAws);
    const service = simAws.ecs().service("orders-worker", "orders");
    const update = async (
      properties: Readonly<Record<string, SimCfnTemplateValue>>,
    ): Promise<void> => {
      await updateOrdersStack(
        simAws,
        ordersTemplate({ desiredCount: 1, imageTag: "1", service: properties }),
      );
    };

    // When one update tags the service, and the next takes it all off.
    await update({
      Tags: [{ Key: "team", Value: "orders" }],
      PropagateTags: "SERVICE",
      EnableECSManagedTags: true,
      EnableExecuteCommand: "true",
    });
    const tagged = service.toOutput({ tags: true });
    await update({});
    const plain = service.toOutput({ tags: true });

    // Then the service had what each template said and nothing else.
    assertObjectMatches(tagged, {
      propagateTags: "SERVICE",
      enableECSManagedTags: true,
      enableExecuteCommand: true,
    });
    assertObjectEquals(tagged.tags, [{ key: "team", value: "orders" }]);
    assertObjectMatches(plain, {
      propagateTags: "NONE",
      enableECSManagedTags: false,
      enableExecuteCommand: false,
    });
    assertArrayEmpty(plain.tags);
  });

  it("replaces a service that is given another name", async () => {
    // Given a deployed service.
    const simAws = new SimAws();
    await deployedOrdersStack(simAws);
    const deployed = simAws.ecs().service("orders-worker", "orders");

    // When the stack is updated with a new name for it.
    await updateOrdersStack(
      simAws,
      ordersTemplate({
        desiredCount: 1,
        imageTag: "1",
        service: { ServiceName: "orders-consumer" },
      }),
    );

    // Then the old service is gone and the new one is running.
    assertFalse(deployed.isActive());
    assertTrue(simAws.ecs().service("orders-consumer", "orders").isActive());
  });
});
