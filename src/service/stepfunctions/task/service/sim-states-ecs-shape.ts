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
];

const containerFields = ["Name", "Environment"];

/**
 * What `ecs:runTask` does to the request and the response.
 *
 * A real definition says which subnets a task runs in and how much CPU it gets.
 * Simulated ECS has neither, and refuses a request carrying them. They are left
 * out here, since a definition carrying them is a good one. The `Command` of a
 * container override goes the same way, because the handler bound to a
 * container is not started by a command.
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
    ...picked(overrides, ["TaskRoleArn"]),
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
