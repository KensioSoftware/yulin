import {
  simStatesPutEventsRequest,
  simStatesSerialised,
  simStatesStartExecutionAnswer,
  simStatesStartExecutionRequest,
} from "./sim-states-message-shapes.js";
import type { SimStatesJob } from "../sync/sim-states-job.js";
import { simStatesAthenaJob } from "../sync/sim-states-athena-job.js";
import { simStatesEcsJob } from "../sync/sim-states-ecs-job.js";
import { SimStatesExecutionJob } from "../sync/sim-states-execution-job.js";
import { simStatesEcsShape } from "./sim-states-ecs-shape.js";
import type { SimStatesServiceShape } from "./sim-states-service-shape.js";

/**
 * One of the integrations Step Functions optimises, and the call it makes.
 */
export interface SimStatesOptimizedIntegration {
  /**
   * The AWS SDK service the integration calls. A `Resource` can name it by
   * another.
   */
  readonly serviceId: string;

  /**
   * The operation as the API writes it.
   */
  readonly operation: string;

  /**
   * What the integration does to the request and the result, where its shape
   * is not the API's own.
   */
  readonly shape?: SimStatesServiceShape;

  /**
   * Whether Step Functions offers `.waitForTaskToken` on it.
   */
  readonly takesToken?: boolean;

  /**
   * The job each form of `.sync` waits for, by the suffix that asks for it.
   */
  readonly jobs?: ReadonlyMap<string, SimStatesJob>;
}

/**
 * The integrations Step Functions optimises, by what a `Resource` writes after
 * `arn:aws:states:::`.
 *
 * An optimized integration is the same call an `aws-sdk` integration makes,
 * with a shape of its own around it. The three that carry a message let it be
 * written as JSON rather than as a string, and `states:startExecution` writes
 * the request in the capitals Amazon States Language uses rather than the ones
 * the Step Functions API does.
 *
 * `lambda:invoke` is not here. A `Task` state invoking a function talks to the
 * function rather than to a simulated service, and reads a handler raising as
 * a task failure of its own.
 */
export const simStatesOptimizedIntegrations: ReadonlyMap<
  string,
  SimStatesOptimizedIntegration
> = new Map<string, SimStatesOptimizedIntegration>([
  ["dynamodb:putItem", { serviceId: "DynamoDB", operation: "putItem" }],
  ["dynamodb:getItem", { serviceId: "DynamoDB", operation: "getItem" }],
  ["dynamodb:updateItem", { serviceId: "DynamoDB", operation: "updateItem" }],
  ["dynamodb:deleteItem", { serviceId: "DynamoDB", operation: "deleteItem" }],
  [
    "sns:publish",
    {
      serviceId: "SNS",
      takesToken: true,
      operation: "publish",
      shape: {
        request: (parameters) => simStatesSerialised(parameters, "Message"),
      },
    },
  ],
  [
    "sqs:sendMessage",
    {
      serviceId: "SQS",
      takesToken: true,
      operation: "sendMessage",
      shape: {
        request: (parameters) => simStatesSerialised(parameters, "MessageBody"),
      },
    },
  ],
  [
    "events:putEvents",
    {
      serviceId: "EventBridge",
      takesToken: true,
      operation: "putEvents",
      shape: { request: simStatesPutEventsRequest },
    },
  ],
  [
    "states:startExecution",
    {
      serviceId: "SFN",
      operation: "startExecution",
      shape: {
        request: simStatesStartExecutionRequest,
        answer: simStatesStartExecutionAnswer,
      },
      takesToken: true,
      jobs: new Map([
        [".sync", new SimStatesExecutionJob("string")],
        [".sync:2", new SimStatesExecutionJob("json")],
      ]),
    },
  ],
  [
    "ecs:runTask",
    {
      serviceId: "ECS",
      operation: "runTask",
      shape: simStatesEcsShape,
      takesToken: true,
      jobs: new Map([[".sync", simStatesEcsJob]]),
    },
  ],
  [
    "athena:startQueryExecution",
    {
      serviceId: "Athena",
      operation: "startQueryExecution",
      jobs: new Map([[".sync", simStatesAthenaJob]]),
    },
  ],
  [
    "athena:stopQueryExecution",
    { serviceId: "Athena", operation: "stopQueryExecution" },
  ],
  [
    "athena:getQueryExecution",
    { serviceId: "Athena", operation: "getQueryExecution" },
  ],
  [
    "athena:getQueryResults",
    { serviceId: "Athena", operation: "getQueryResults" },
  ],
]);
