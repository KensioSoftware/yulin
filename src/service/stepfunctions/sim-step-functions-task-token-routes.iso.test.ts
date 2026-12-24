import {
  ListExecutionsCommand,
  SendTaskFailureCommand,
  SendTaskHeartbeatCommand,
  SFNClient,
  StopExecutionCommand,
} from "@aws-sdk/client-sfn";
import {
  assertArrayEquals,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { statesExecutionRoleFactory } from "../../../test/stepfunctions/states-execution-role.factory.js";
import { statesExecutionFactory } from "../../../test/stepfunctions/states-execution.factory.js";
import { statesTaskFunctionFactory } from "../../../test/stepfunctions/states-task-function.factory.js";
import { SimSdk } from "../../sdk/index.js";
import { SimAws } from "../aws/sim-aws.js";

describe("Where a Step Functions task token goes", () => {
  it("gives up on a sibling branch's token when a branch fails", async () => {
    // Given two branches waiting for tokens.
    const simAws = new SimAws();
    const tokens: string[] = [];

    await statesTaskFunctionFactory.make(
      {
        handler: (event: unknown): void => {
          tokens.push((event as { token: string }).token);
        },
      },
      simAws,
    );

    const branch = {
      StartAt: "Ask",
      States: {
        Ask: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
          Parameters: {
            FunctionName: "check-enrolment",
            Payload: { "token.$": "$$.Task.Token" },
          },
          End: true,
        },
      },
    };

    await statesExecutionFactory.make(
      { state: { Type: "Parallel", Branches: [branch, branch], End: true } },
      simAws,
    );

    const [first, second] = tokens;

    // When one fails.
    await simAws
      .stepFunctions()
      .sendTaskFailure({ input: { taskToken: first } });

    // Then the other's token answers for nothing.
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .stepFunctions()
        .sendTaskSuccess({ input: { taskToken: second, output: "{}" } }),
    );

    assertIdentical(error.name, "TaskTimedOut");
  });

  it("sends its token through a queue", async () => {
    // Given a queue an approver reads from.
    const simAws = new SimAws();
    const { QueueUrl: queueUrl } = await simAws
      .sqs()
      .createQueue({ input: { QueueName: "approvals" } });
    const roleArn = await statesExecutionRoleFactory.make(
      {
        statements: [
          { Effect: "Allow", Action: "sqs:SendMessage", Resource: "*" },
        ],
      },
      simAws,
    );
    const created = await simAws.stepFunctions().createStateMachine({
      input: {
        name: "Approval",
        roleArn,
        definition: JSON.stringify({
          StartAt: "Ask",
          States: {
            Ask: {
              Type: "Task",
              Resource: "arn:aws:states:::sqs:sendMessage.waitForTaskToken",
              Parameters: {
                QueueUrl: queueUrl,
                MessageBody: { "token.$": "$$.Task.Token" },
              },
              End: true,
            },
          },
        }),
      },
    });
    const { executionArn } = await simAws.stepFunctions().startExecution({
      input: { stateMachineArn: created.stateMachineArn },
    });

    // When the approver answers the message.
    const received = await simAws
      .sqs()
      .receiveMessage({ input: { QueueUrl: queueUrl } });
    const body = JSON.parse(received.Messages?.[0]?.Body ?? "{}") as {
      token: string;
    };

    await simAws.stepFunctions().sendTaskSuccess({
      input: { taskToken: body.token, output: '"approved"' },
    });

    // Then the execution finished with the answer.
    const finished = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(finished.output, '"approved"');
  });

  it("fails where the call carrying the token does", async () => {
    // Given a function that raises before it can pass the token on.
    const simAws = new SimAws();

    await statesTaskFunctionFactory.make(
      {
        handler: (): never => {
          throw new TypeError("No approver on duty");
        },
      },
      simAws,
    );

    // When a workflow sends it one.
    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
          Parameters: { FunctionName: "check-enrolment" },
          End: true,
        },
      },
      simAws,
    );

    // Then the state fails with what the function raised.
    const failed = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    assertIdentical(failed.status, "FAILED");
    assertStringIncludes(failed.cause ?? "", "No approver on duty");
  });

  it("is answered through the SDK", async () => {
    // Given two executions waiting for tokens, and a worker using the SDK.
    const simAws = new SimAws();
    const tokens: string[] = [];

    await statesTaskFunctionFactory.make(
      {
        handler: (event: unknown): void => {
          tokens.push((event as { token: string }).token);
        },
      },
      simAws,
    );

    const executionArn = await statesExecutionFactory.make(
      {
        state: {
          Type: "Task",
          Resource: "arn:aws:states:::lambda:invoke.waitForTaskToken",
          Parameters: {
            FunctionName: "check-enrolment",
            Payload: { "token.$": "$$.Task.Token" },
          },
          End: true,
        },
      },
      simAws,
    );
    const { stateMachineArn } = await simAws
      .stepFunctions()
      .describeExecution({ input: { executionArn } });

    const withdrawn = await simAws
      .stepFunctions()
      .startExecution({ input: { stateMachineArn } });

    using simSdk = new SimSdk({ simAws });
    simSdk.intercept(SFNClient);

    const client = new SFNClient({ region: "us-east-1" });

    // When the worker reports on the first and an operator stops the second.
    await client.send(new SendTaskHeartbeatCommand({ taskToken: tokens[0] }));
    await client.send(
      new SendTaskFailureCommand({ taskToken: tokens[0], error: "Refused" }),
    );
    await client.send(
      new StopExecutionCommand({ executionArn: withdrawn.executionArn }),
    );

    // Then both have ended, and are listed newest first.
    const { executions = [] } = await client.send(
      new ListExecutionsCommand({ stateMachineArn }),
    );

    assertArrayEquals(
      executions.map(({ status = "" }) => status),
      ["ABORTED", "FAILED"],
    );
  });
});
