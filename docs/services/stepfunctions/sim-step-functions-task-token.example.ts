/**
 * A workflow that waits for an approval sent back with a task token.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const queue = await simAws
  .sqs()
  .createQueue(new CreateQueueCommand({ QueueName: "approvals" }));

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "WorkflowRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "states.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);

await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "WorkflowRole",
    PolicyName: "AskForApproval",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: { Effect: "Allow", Action: "sqs:SendMessage", Resource: "*" },
    }),
  }),
);

const created = await simAws.stepFunctions().createStateMachine({
  input: {
    name: "Approval",
    roleArn: role.Role.Arn,
    definition: JSON.stringify({
      StartAt: "Ask",
      States: {
        Ask: {
          Type: "Task",
          Resource: "arn:aws:states:::sqs:sendMessage.waitForTaskToken",
          Parameters: {
            QueueUrl: queue.QueueUrl,
            MessageBody: {
              "student.$": "$.student",
              "token.$": "$$.Task.Token",
            },
          },
          HeartbeatSeconds: 3600,
          End: true,
        },
      },
    }),
  },
});

const { executionArn } = await simAws.stepFunctions().startExecution({
  input: {
    stateMachineArn: created.stateMachineArn,
    input: JSON.stringify({ student: "Wei" }),
  },
});

// The execution is RUNNING until the approver answers.
const received = await simAws
  .sqs()
  .receiveMessage(new ReceiveMessageCommand({ QueueUrl: queue.QueueUrl }));
const request = JSON.parse(received.Messages?.[0]?.Body ?? "{}") as {
  token: string;
};

await simAws.stepFunctions().sendTaskSuccess({
  input: {
    taskToken: request.token,
    output: JSON.stringify({ approved: true }),
  },
});

const described = await simAws
  .stepFunctions()
  .describeExecution({ input: { executionArn } });

console.log(described.status); // SUCCEEDED
console.log(described.output); // {"approved":true}
