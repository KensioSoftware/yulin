import { randomUUID } from "node:crypto";
import { isRecord } from "../../../../util/type-guard/record.js";
import { simSqsIntegerParameter } from "../../error/sim-sqs-integer-parameter.js";
import {
  SimSqsInvalidParameterValue,
  SimSqsMissingParameter,
} from "../../error/sim-sqs.error.js";

const maximumRate = 500;
const maximumTasksListed = 10;

/**
 * How many messages a second a move task was asked to keep to, if any.
 */
export function simSqsMoveRate(rate: number | undefined): number | undefined {
  return rate === undefined
    ? undefined
    : simSqsIntegerParameter({
        name: "MaxNumberOfMessagesPerSecond",
        value: rate,
        minimum: 1,
        maximum: maximumRate,
      });
}

/**
 * How many move tasks to list, which is the latest one unless a request asks
 * for more.
 */
export function simSqsMoveTaskCount(count = 1): number {
  return simSqsIntegerParameter({
    name: "MaxResults",
    value: count,
    minimum: 1,
    maximum: maximumTasksListed,
  });
}

/**
 * A new handle for a task on a queue, carrying the queue's ARN.
 */
export function simSqsMoveTaskHandle(sourceArn: string): string {
  return Buffer.from(
    JSON.stringify({ taskId: randomUUID(), sourceArn }),
  ).toString("base64");
}

/**
 * The ARN of the queue a task handle belongs to, which the handle carries.
 */
export function simSqsMoveTaskSourceArn(handle: string | undefined): string {
  if (handle === undefined || handle === "") {
    throw new SimSqsMissingParameter(
      "The request must contain the parameter TaskHandle.",
    );
  }

  try {
    const task: unknown = JSON.parse(
      Buffer.from(handle, "base64").toString("utf8"),
    );

    if (isRecord(task) && typeof task["sourceArn"] === "string") {
      return task["sourceArn"];
    }
  } catch {
    // Refused below, along with a handle that parses to anything else.
  }

  throw new SimSqsInvalidParameterValue(
    "Value for parameter TaskHandle is invalid.",
  );
}
