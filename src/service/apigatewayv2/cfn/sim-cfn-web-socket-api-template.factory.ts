import { MappedFactory } from "@kensio/part-factory";

import type { CfnTemplateBodyRecord } from "../../cloudformation/template/sim-cfn-template.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * What a test asks for when it wants a template deploying a WebSocket API in
 * front of a Lambda function.
 *
 * The `*Properties` records are merged in last. A test states the one property
 * it is about.
 */
export interface SimCfnWebSocketApiTemplateInput {
  /** The inline function code every route hands its events to. */
  readonly handlerSource: string;
  /**
   * The logical ID of each route, and the route key it carries. These are added
   * to the `$default` route every template here has.
   */
  readonly routes: Readonly<Record<string, string>>;
  readonly apiProperties: SimCfnTemplateValueRecord;
  readonly stageProperties: SimCfnTemplateValueRecord;
  readonly integrationProperties: SimCfnTemplateValueRecord;
  /** Extra properties for one route, keyed by its logical ID. */
  readonly routeProperties: Readonly<Record<string, SimCfnTemplateValueRecord>>;
  /** Resources the template carries beyond the ones built here. */
  readonly resources: SimCfnTemplateValueRecord;
  readonly outputs: SimCfnTemplateValueRecord;
}

/**
 * Builds a template deploying a WebSocket API whose routes all invoke one
 * function.
 *
 * The integration URI is the wrapped `/invocations` ARN CDK writes, and the
 * `AWS::Lambda::Permission` is what lets API Gateway invoke the function.
 */
export const simCfnWebSocketApiTemplateFactory = new MappedFactory<
  SimCfnWebSocketApiTemplateInput,
  CfnTemplateBodyRecord
>(
  () => ({
    handlerSource: "exports.handler = async () => ({ statusCode: 200 });",
    routes: { DefaultRoute: "$default" },
    apiProperties: {},
    stageProperties: {},
    integrationProperties: {},
    routeProperties: {},
    resources: {},
    outputs: {},
  }),
  (input) => ({
    Resources: {
      HandlerRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          AssumeRolePolicyDocument: {
            Version: "2012-10-17",
            Statement: [
              {
                Effect: "Allow",
                Principal: { Service: "lambda.amazonaws.com" },
                Action: "sts:AssumeRole",
              },
            ],
          },
        },
      },
      Handler: {
        Type: "AWS::Lambda::Function",
        Properties: {
          Role: { "Fn::GetAtt": ["HandlerRole", "Arn"] },
          Code: { ZipFile: input.handlerSource },
          Handler: "index.handler",
          Runtime: "nodejs22.x",
        },
      },
      HandlerPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          Action: "lambda:InvokeFunction",
          FunctionName: { "Fn::GetAtt": ["Handler", "Arn"] },
          Principal: "apigateway.amazonaws.com",
          SourceArn: {
            "Fn::Join": [
              "",
              [
                "arn:aws:execute-api:",
                { Ref: "AWS::Region" },
                ":",
                { Ref: "AWS::AccountId" },
                ":",
                { Ref: "Api" },
                "/*",
              ],
            ],
          },
        },
      },
      Api: {
        Type: "AWS::ApiGatewayV2::Api",
        Properties: {
          Name: "chat",
          ProtocolType: "WEBSOCKET",
          RouteSelectionExpression: "$request.body.action",
          ...input.apiProperties,
        },
      },
      Stage: {
        Type: "AWS::ApiGatewayV2::Stage",
        Properties: {
          ApiId: { Ref: "Api" },
          StageName: "dev",
          AutoDeploy: true,
          ...input.stageProperties,
        },
      },
      Integration: {
        Type: "AWS::ApiGatewayV2::Integration",
        Properties: {
          ApiId: { Ref: "Api" },
          IntegrationType: "AWS_PROXY",
          IntegrationUri: {
            "Fn::Join": [
              "",
              [
                "arn:aws:apigateway:",
                { Ref: "AWS::Region" },
                ":lambda:path/2015-03-31/functions/",
                { "Fn::GetAtt": ["Handler", "Arn"] },
                "/invocations",
              ],
            ],
          },
          ...input.integrationProperties,
        },
      },
      ...routeResources(input),
      ...input.resources,
    },
    Outputs: {
      ApiId: { Value: { Ref: "Api" } },
      ...input.outputs,
    },
  }),
);

/**
 * One AWS::ApiGatewayV2::Route Resource per route key, all pointing at the one
 * integration.
 */
function routeResources(
  input: SimCfnWebSocketApiTemplateInput,
): SimCfnTemplateValueRecord {
  return Object.fromEntries(
    Object.entries(input.routes).map(([logicalId, routeKey]) => [
      logicalId,
      {
        Type: "AWS::ApiGatewayV2::Route",
        Properties: {
          ApiId: { Ref: "Api" },
          RouteKey: routeKey,
          AuthorizationType: "NONE",
          Target: {
            "Fn::Join": ["/", ["integrations", { Ref: "Integration" }]],
          },
          ...new Map(Object.entries(input.routeProperties)).get(logicalId),
        },
      },
    ]),
  );
}
