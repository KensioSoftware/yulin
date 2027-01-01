import type {
  JSONObject,
  JSONValue,
} from "../../../../util/type-guard/json.js";
import { isRecord } from "../../../../util/type-guard/record.js";
import {
  simStatesLowerMembers,
  simStatesUpperMembers,
} from "./sim-states-member-case.js";
import type { SimStatesServiceShape } from "./sim-states-service-shape.js";

/**
 * The fields of a `RunTask` simulated ECS reads.
 */
const requestFields = [
  "Cluster",
  "TaskDefinition",
  "Count",
  "Group",
  "LaunchType",
  "StartedBy",
  "NetworkConfiguration",
  "CapacityProviderStrategy",
  "PlatformVersion",
  "PlacementConstraints",
  "PlacementStrategy",
  "EnableECSManagedTags",
  "EnableExecuteCommand",
  "PropagateTags",
  "Tags",
];

const overrideFields = [
  "TaskRoleArn",
  "ExecutionRoleArn",
  "Cpu",
  "Memory",
  "EphemeralStorage",
];

const containerFields = [
  "Name",
  "Command",
  "Environment",
  "Cpu",
  "Memory",
  "MemoryReservation",
];

/**
 * What `ecs:runTask` does to the request and the response.
 *
 * A field simulated ECS refuses, such as `VolumeConfigurations`, is left out
 * here, since a definition carrying it is a good one.
 */
export const simStatesEcsShape: SimStatesServiceShape = {
  request: (parameters): JSONObject => {
    const overrides = parameters["Overrides"];

    return simStatesLowerMembers({
      ...picked(parameters, requestFields),
      ...(isRecord(overrides) && { Overrides: overridesRequest(overrides) }),
    }) as JSONObject;
  },
  answer: simStatesUpperMembers,
};

function overridesRequest(overrides: JSONObject): JSONObject {
  const containers = overrides["ContainerOverrides"];

  return {
    ...picked(overrides, overrideFields),
    ...(Array.isArray(containers) && {
      ContainerOverrides: containers.map((container): JSONValue =>
        isRecord(container) ? picked(container, containerFields) : container,
      ),
    }),
  };
}

function picked(from: JSONObject, fields: readonly string[]): JSONObject {
  return Object.fromEntries(
    Object.entries(from).filter(([field]) => fields.includes(field)),
  );
}
