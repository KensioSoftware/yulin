import { CreateEventSourceMappingCommand } from "@aws-sdk/client-lambda";
import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  makeConsumerFunction,
  makePollingRole,
  makeSourceQueue,
  recordingHandler,
} from "../../../../../test/lambda/event-source-fixture.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../function/code/lambda-zip-file-input.js";
import { SimLambda } from "../../sim-lambda.js";
import type { SimCreateEventSourceMappingCommandInput } from "./event-source-mapping.command.js";

interface MappableSimAws {
  readonly simAws: SimAws;
  readonly queueArn: string;
  readonly functionName: string;
}

async function simAwsReadyToMap(): Promise<MappableSimAws> {
  const simAws = new SimAws();
  const { queueArn } = await makeSourceQueue(simAws);
  const roleArn = await makePollingRole(simAws, queueArn);
  const functionName = await makeConsumerFunction(
    simAws,
    roleArn,
    recordingHandler().handler,
  );

  return { simAws, queueArn, functionName };
}

/**
 * Try to create a mapping with an input, and answer with what it was refused
 * with.
 */
async function refusedMapping(
  ready: MappableSimAws,
  input: Partial<SimCreateEventSourceMappingCommandInput>,
): Promise<Error> {
  return await assertThrowsErrorAsync(async () => {
    await ready.simAws.lambda().createEventSourceMapping({
      input: {
        EventSourceArn: ready.queueArn,
        FunctionName: ready.functionName,
        ...input,
      },
    });
  });
}

describe("sim Lambda CreateEventSourceMapping validation", () => {
  it("requires an event source ARN", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names no event source.
    const error = await refusedMapping(ready, { EventSourceArn: undefined });

    // Then the request is refused as invalid.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "eventSourceArn");
  });

  it("requires a function name", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names no function.
    const error = await refusedMapping(ready, { FunctionName: undefined });

    // Then the request is refused as invalid.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "functionName");
  });

  it("refuses an event source this simulation does not poll", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names an MSK cluster, which is a real Lambda event source
    // this simulation has no broker for.
    const error = await refusedMapping(ready, {
      EventSourceArn:
        "arn:aws:kafka:eu-west-2:111111111111:cluster/orders/a1b2c3d4-1",
    });

    // Then it is refused rather than accepted and never delivered from, and
    // the refusal says what a mapping may name instead.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(
      error.message,
      "names no simulated Lambda event source",
    );
    assertStringIncludes(
      error.message,
      "SQS queues, DynamoDB streams and Kinesis streams are the simulated",
    );
    assertStringIncludes(
      error.message,
      "arn:aws:sqs:<region>:<account-id>:<queue-name>",
    );
  });

  it("refuses an input belonging to an event source this simulation does not have", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names Kafka topics, which no simulated source has.
    const error = await refusedMapping(ready, { Topics: ["orders"] });

    // Then it is refused, naming the sources there are instead.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(error.message, "Topics");
    assertStringIncludes(
      error.message,
      "SQS queues, DynamoDB streams and Kinesis streams are the simulated",
    );
  });

  it("refuses a starting position on a queue mapping", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks a queue where to start reading.
    const error = await refusedMapping(ready, { StartingPosition: "LATEST" });

    // Then it is refused: a queue only has a front, so where to start is not
    // something a mapping on one can say.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(
      error.message,
      "StartingPosition is not valid for a queue",
    );
  });

  it("refuses bisection on a queue mapping, which does not count attempts", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping on the queue asks to bisect a batch its function threw on.
    const error = await refusedMapping(ready, {
      BisectBatchOnFunctionError: true,
    });

    // Then it is refused, as real Lambda refuses it: a message the function
    // never handles is the queue's own problem once the batch goes back.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(
      error.message,
      "BisectBatchOnFunctionError is not valid for a queue",
    );
  });

  it("refuses a queue in another Account or Region", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names a queue belonging to another Account.
    const error = await refusedMapping(ready, {
      EventSourceArn: "arn:aws:sqs:eu-west-2:222222222222:orders",
    });

    // Then it is refused, as a queue can only feed a function beside it.
    assertStringIncludes(error.message, "its own Account and Region");
  });

  it("refuses a queue batch over ten with no batching window", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks for a batch of fifty and no window to gather it in.
    const error = await refusedMapping(ready, { BatchSize: 50 });

    // Then it is refused as real Lambda refuses it.
    assertStringIncludes(
      error.message,
      "Maximum batch window in seconds must be greater than 0",
    );
  });

  it("refuses a batch size that is not a whole number", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks for two and a half messages at a time.
    const error = await refusedMapping(ready, { BatchSize: 2.5 });

    // Then it is refused here rather than failing later inside a poll.
    assertStringIncludes(error.message, "BatchSize 2.5 is out of range");
  });

  it("refuses a batching window longer than five minutes", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks to batch for longer than real Lambda allows.
    const error = await refusedMapping(ready, {
      MaximumBatchingWindowInSeconds: 301,
    });

    // Then it is refused.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "maximumBatchingWindowInSeconds");
  });

  it("refuses a failed-batch limit on a queue mapping", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping on the queue asks for a retry quota.
    const error = await refusedMapping(ready, { MaximumRetryAttempts: 2 });

    // Then it is refused, because a message the function never handles goes
    // back to the queue and is the queue's own redrive policy to answer for.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(error.message, "redrive policy");
  });

  it("refuses a record age on a queue mapping", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping on the queue asks to discard old messages.
    const error = await refusedMapping(ready, {
      MaximumRecordAgeInSeconds: 60,
    });

    // Then it is refused rather than accepted and never acted on.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(error.message, "MaximumRecordAgeInSeconds");
  });

  it("refuses a function response type Lambda does not have", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping names a response type that is not a Lambda one.
    const error = await refusedMapping(ready, {
      FunctionResponseTypes: ["ReportEverything"],
    });

    // Then it is refused.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(error.message, "ReportEverything");
  });

  it("refuses a queue filter on anything but the message body", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks to filter on a message's metadata.
    const error = await refusedMapping(ready, {
      FilterCriteria: { Filters: [{ Pattern: '{"messageId":["order-1"]}' }] },
    });

    // Then it is refused, since real Lambda filters a queue on the body alone.
    assertStringIncludes(error.message, "FilterCriteria");
    assertStringIncludes(error.message, "messageId");
  });

  it("refuses a filter operator that only EventBridge has", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks for one, on its own, in an $or and inside another
    // operator.
    const wildcard = await refusedMapping(ready, {
      FilterCriteria: {
        Filters: [{ Pattern: '{"body":[{"wildcard":"order-*"}]}' }],
      },
    });
    const cidr = await refusedMapping(ready, {
      FilterCriteria: {
        Filters: [
          {
            Pattern:
              '{"body":{"$or":[{"ip":[{"cidr":"10.0.0.0/8"}]},{"id":["a"]}]}}',
          },
        ],
      },
    });
    const nested = await refusedMapping(ready, {
      FilterCriteria: {
        Filters: [
          { Pattern: '{"body":[{"anything-but":{"wildcard":"order-*"}}]}' },
        ],
      },
    });

    // Then each is refused by name.
    assertStringIncludes(wildcard.message, "FilterCriteria");
    assertStringIncludes(wildcard.message, "has no wildcard operator");
    assertStringIncludes(cidr.message, "has no cidr operator");
    assertStringIncludes(nested.message, "has no wildcard operator");
  });

  it("refuses more filters than a mapping takes", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping asks for eleven filters, one past the most any Account's
    // quota allows.
    const error = await refusedMapping(ready, {
      FilterCriteria: {
        Filters: Array.from({ length: 11 }, (_, index) => ({
          Pattern: JSON.stringify({ body: [`order-${String(index)}`] }),
        })),
      },
    });

    // Then it is refused, as real Lambda refuses it at creation.
    assertIdentical(error.name, "InvalidParameterValueException");
    assertStringIncludes(error.message, "at most 10");
  });

  it("refuses a filter pattern longer than 4096 characters", async () => {
    // Given a queue and a function.
    const ready = await simAwsReadyToMap();

    // When a mapping's one pattern runs past the length Lambda takes.
    const error = await refusedMapping(ready, {
      FilterCriteria: {
        Filters: [{ Pattern: JSON.stringify({ body: ["x".repeat(4100)] }) }],
      },
    });

    // Then it is refused by the request's own validation.
    assertIdentical(error.name, "ValidationException");
    assertStringIncludes(
      error.message,
      "filterCriteria.filters.1.member.pattern",
    );
  });

  it("refuses a mapping on a standalone simulated Lambda with no queues", async () => {
    // Given a simulated Lambda constructed outside SimAws.
    const lambda = new SimLambda({
      accountRegionScope: {
        accountId: "111111111111" as SimAwsAccountId,
        regionName: "eu-west-2",
      },
    });

    await lambda.createFunction({
      input: {
        FunctionName: "order-consumer",
        Role: "arn:aws:iam::111111111111:role/OrderConsumerRole",
        Code: { ZipFile: makeLambdaZipFileInput(recordingHandler().handler) },
      },
    });

    // When a mapping is created on it.
    const error = await assertThrowsErrorAsync(async () => {
      await lambda.createEventSourceMapping(
        new CreateEventSourceMappingCommand({
          EventSourceArn: "arn:aws:sqs:eu-west-2:111111111111:orders",
          FunctionName: "order-consumer",
        }),
      );
    });

    // Then it says there is no simulated SQS to poll.
    assertStringIncludes(error.message, "no simulated SQS to poll");
  });
});
