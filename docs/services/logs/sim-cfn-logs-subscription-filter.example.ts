/**
 * Deploying a subscription filter from a template.
 */

import { DescribeSubscriptionFiltersCommand } from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const logGroupName = "/orders/api";

await simAws.cloudFormation().deployTemplate({
  stackName: "orders",
  template: {
    Resources: {
      OrderLogStream: {
        Type: "AWS::Kinesis::Stream",
        Properties: { ShardCount: 1 },
      },
      LogsToKinesis: {
        Type: "AWS::IAM::Role",
        Properties: {
          AssumeRolePolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "logs.amazonaws.com" },
                Action: "sts:AssumeRole",
              },
            ],
          },
          Policies: [
            {
              PolicyName: "PutRecords",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Effect: "Allow",
                    Action: "kinesis:PutRecord",
                    Resource: { "Fn::GetAtt": ["OrderLogStream", "Arn"] },
                  },
                ],
              },
            },
          ],
        },
      },
      OrderLogs: {
        Type: "AWS::Logs::LogGroup",
        Properties: { LogGroupName: logGroupName },
      },
      OrderErrors: {
        Type: "AWS::Logs::SubscriptionFilter",
        Properties: {
          LogGroupName: { Ref: "OrderLogs" },
          FilterPattern: "ERROR",
          DestinationArn: { "Fn::GetAtt": ["OrderLogStream", "Arn"] },
          RoleArn: { "Fn::GetAtt": ["LogsToKinesis", "Arn"] },
        },
      },
    },
  },
});

const { subscriptionFilters } = await simAws
  .logs()
  .describeSubscriptionFilters(
    new DescribeSubscriptionFiltersCommand({ logGroupName }),
  );

console.log(subscriptionFilters?.[0]?.filterPattern); // ERROR
