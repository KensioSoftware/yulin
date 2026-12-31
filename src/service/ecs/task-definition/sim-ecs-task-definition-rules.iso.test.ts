import {
  type ContainerDefinition,
  RegisterTaskDefinitionCommand,
  type RegisterTaskDefinitionCommandInput,
} from "@aws-sdk/client-ecs";
import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { SimEcsClientException } from "../error/sim-ecs.error.js";

describe("Refusing a task definition no task could start from", () => {
  const image = "orders:1";
  const app: ContainerDefinition = { name: "app", image };
  const agent: ContainerDefinition = { name: "agent", image, essential: false };

  it.each<[string, Partial<RegisterTaskDefinitionCommandInput>, string]>([
    [
      "no essential container",
      { containerDefinitions: [agent] },
      "at least one essential container",
    ],
    [
      "a dependency on a container it does not declare",
      {
        containerDefinitions: [
          {
            ...app,
            dependsOn: [{ containerName: "agent", condition: "START" }],
          },
        ],
      },
      "does not declare",
    ],
    [
      "a dependency on a condition there is not",
      {
        containerDefinitions: [
          agent,
          {
            ...app,
            dependsOn: [
              { containerName: "agent", condition: "READY" as "START" },
            ],
          },
        ],
      },
      "condition READY",
    ],
    [
      "a wait for an essential container to exit",
      {
        containerDefinitions: [
          app,
          {
            ...agent,
            dependsOn: [{ containerName: "app", condition: "SUCCESS" }],
          },
        ],
      },
      "essential container",
    ],
    [
      "a wait for the health of a container with no health check",
      {
        containerDefinitions: [
          agent,
          {
            ...app,
            dependsOn: [{ containerName: "agent", condition: "HEALTHY" }],
          },
        ],
      },
      "no healthCheck",
    ],
    [
      "containers waiting for each other",
      {
        containerDefinitions: [
          {
            ...app,
            dependsOn: [{ containerName: "agent", condition: "START" }],
          },
          {
            ...agent,
            dependsOn: [{ containerName: "app", condition: "START" }],
          },
        ],
      },
      "in a cycle: app, agent",
    ],
    [
      "secrets with no Role to read them as",
      {
        executionRoleArn: "",
        containerDefinitions: [
          { ...app, secrets: [{ name: "KEY", valueFrom: "/orders/key" }] },
        ],
      },
      "executionRoleArn",
    ],
    [
      "Fargate without the settings it needs",
      { requiresCompatibilities: ["FARGATE"], networkMode: "awsvpc" },
      "requires FARGATE",
    ],
  ])("refuses %s", async (_name, input, message) => {
    // Given simulated ECS.
    const simEcs = new SimAws().ecs();

    // When such a task definition is registered.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simEcs.registerTaskDefinition(
          new RegisterTaskDefinitionCommand({
            family: "orders",
            containerDefinitions: [app],
            ...input,
          }),
        ),
    );

    // Then it is refused there, before anything tries to run it.
    assertInstanceOf(error, SimEcsClientException);
    assertStringIncludes(error.message, message);
  });
});
