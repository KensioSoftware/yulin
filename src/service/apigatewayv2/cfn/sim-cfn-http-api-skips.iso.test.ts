import {
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertStringIncludes,
  assertTrue,
  assertTypeString,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  deployHttpApi,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/apigatewayv2/cfn-deploy.js";
import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import { simWebSocketApiLambdaProxyFactory } from "../websocket/sim-web-socket-api-lambda-proxy.factory.js";
import { simCfnHttpApiTemplateFactory } from "./sim-cfn-http-api-template.factory.js";
import { simCfnImportedHttpApiTemplateFactory } from "./sim-cfn-imported-http-api-template.factory.js";

describe("Deploying a template with an HTTP API Resource that is not simulated", () => {
  /** The logical ID of every Resource a stack skipped. */
  function skippedIds(stack: SimCfnDeployedStack): string[] {
    return stack.skippedResources.map((resource) => resource.logicalId);
  }

  function skippedReason(stack: SimCfnDeployedStack, id: string): string {
    const reason = stack.getResource(id)?.skippedReason;
    assertNonNullable(reason);

    return reason;
  }

  async function get(
    simAws: SimAws,
    stack: SimCfnDeployedStack,
    path: string,
  ): Promise<Response> {
    const apiEndpoint = stack.outputs.get("ApiEndpoint")?.value;
    assertTypeString(apiEndpoint);

    return await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: `${apiEndpoint}${path}` }).toString(),
    );
  }

  it("skips a WebSocket API and everything on it", async () => {
    // Given a template whose API asks for the WebSocket protocol
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        apiProperties: { ProtocolType: "WEBSOCKET" },
      }),
    );

    // Then the function deploys, and the API and its parts are recorded
    assertTrue(stack.getResource("Handler")?.deployed);
    expect(new Set(skippedIds(stack))).toStrictEqual(
      new Set(["Api", "Integration", "Route1", "Stage"]),
    );
    assertStringIncludes(
      skippedReason(stack, "Api"),
      "WebSocket APIs are not simulated",
    );
    assertStringIncludes(
      skippedReason(stack, "Stage"),
      "its ApiId is Api, which was skipped",
    );
  });

  it("skips a Resource on a WebSocket API that a command made", async () => {
    // Given a WebSocket API made by CreateApi
    const simAws = simAwsInEuWest2();
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    // When a template declares a stage on it
    const stack = await deployHttpApi(simAws, {
      Resources: {
        Stage: {
          Type: "AWS::ApiGatewayV2::Stage",
          Properties: { ApiId: api.apiId, StageName: "live", AutoDeploy: true },
        },
      },
    });

    // Then the stage is recorded, and the API is left as it was
    assertStringIncludes(
      skippedReason(stack, "Stage"),
      "WebSocket APIs are not simulated",
    );
    expect(api.stages.list().map((stage) => stage.stageName)).toStrictEqual([
      "dev",
    ]);
  });

  it("skips an integration calling an AWS service, and its route", async () => {
    // Given one route to a function and one putting requests on a queue
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeKeys: ["GET /orders"],
        resources: {
          QueueIntegration: {
            Type: "AWS::ApiGatewayV2::Integration",
            Properties: {
              ApiId: { Ref: "Api" },
              IntegrationType: "AWS_PROXY",
              IntegrationSubtype: "SQS-SendMessage",
              PayloadFormatVersion: "1.0",
            },
          },
          QueueRoute: {
            Type: "AWS::ApiGatewayV2::Route",
            Properties: {
              ApiId: { Ref: "Api" },
              RouteKey: "GET /queue",
              Target: {
                "Fn::Join": [
                  "/",
                  ["integrations", { Ref: "QueueIntegration" }],
                ],
              },
            },
          },
        },
      }),
    );

    // When a request reaches each of them
    const orders = await get(simAws, stack, "/orders");
    const queue = await get(simAws, stack, "/queue");

    // Then only the function's route was deployed
    assertResponseStatus(orders, 200, await describeResponse(orders));
    assertResponseStatus(queue, 404, await describeResponse(queue));
    expect(new Set(skippedIds(stack))).toStrictEqual(
      new Set(["QueueIntegration", "QueueRoute"]),
    );
    assertStringIncludes(
      skippedReason(stack, "QueueIntegration"),
      "IntegrationSubtype SQS-SendMessage calls an AWS service",
    );
    assertStringIncludes(
      skippedReason(stack, "QueueRoute"),
      "its Target is QueueIntegration, which was skipped",
    );
  });

  it("skips an integration with a function that was skipped", async () => {
    // Given an integration naming a Python function, which nothing here runs
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        resources: {
          PythonHandler: {
            Type: "AWS::Lambda::Function",
            Properties: {
              Role: { "Fn::GetAtt": ["HandlerRole", "Arn"] },
              Code: { ZipFile: "def handler(event, context): return 'ok'" },
              Handler: "index.handler",
              Runtime: "python3.13",
            },
          },
          PythonIntegration: {
            Type: "AWS::ApiGatewayV2::Integration",
            Properties: {
              ApiId: { Ref: "Api" },
              IntegrationType: "AWS_PROXY",
              IntegrationUri: { "Fn::GetAtt": ["PythonHandler", "Arn"] },
              PayloadFormatVersion: "2.0",
            },
          },
        },
      }),
    );

    // Then the API deploys without that integration
    assertTrue(stack.getResource("Route1")?.deployed);
    expect(new Set(skippedIds(stack))).toStrictEqual(
      new Set(["PythonHandler", "PythonIntegration"]),
    );
  });

  it("never serves a route whose authorizer was skipped", async () => {
    // Given a route behind an authorizer reading its token from a stage
    // variable, which is not simulated
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeKeys: ["GET /orders"],
        routeProperties: {
          AuthorizationType: "JWT",
          AuthorizerId: { Ref: "Authorizer" },
        },
        resources: {
          Authorizer: {
            Type: "AWS::ApiGatewayV2::Authorizer",
            Properties: {
              ApiId: { Ref: "Api" },
              Name: "tokens",
              AuthorizerType: "JWT",
              IdentitySource: ["$stageVariables.token"],
              JwtConfiguration: {
                Issuer: "https://issuer.example",
                Audience: ["orders"],
              },
            },
          },
        },
      }),
    );

    // When a request arrives with no token
    const response = await get(simAws, stack, "/orders");

    // Then there is no route to answer it
    assertResponseStatus(response, 404, await describeResponse(response));
    expect(new Set(skippedIds(stack))).toStrictEqual(
      new Set(["Authorizer", "Route1"]),
    );
    assertStringIncludes(
      skippedReason(stack, "Route1"),
      "its AuthorizerId is Authorizer, which was skipped",
    );
  });

  it("serves a stage that names a Deployment", async () => {
    // Given a stage serving a Deployment, as a template without AutoDeploy
    // declares one
    const simAws = simAwsInEuWest2();
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeKeys: ["GET /orders"],
        stageProperties: {
          AutoDeploy: false,
          DeploymentId: { Ref: "Deployment" },
        },
        resources: {
          Deployment: {
            Type: "AWS::ApiGatewayV2::Deployment",
            DependsOn: ["Route1"],
            Properties: { ApiId: { Ref: "Api" } },
          },
        },
      }),
    );

    // When a request reaches it
    const response = await get(simAws, stack, "/orders");

    // Then the stage serves the API, and the Deployment is recorded
    assertResponseStatus(response, 200, await describeResponse(response));
    assertStringIncludes(
      ignoredReasons(stack).join("\n"),
      "Stage AWS::ApiGatewayV2::Stage property DeploymentId is not applied",
    );
  });

  it("skips a stage nothing is deployed to, and a mapping to it", async () => {
    // Given a stage with no Deployment, mapped to a custom domain by name
    const simAws = simAwsInEuWest2();
    const domainName = "api.example.com";
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        stageProperties: { AutoDeploy: false, StageName: "live" },
        resources: {
          Certificate: {
            Type: "AWS::CertificateManager::Certificate",
            Properties: { DomainName: domainName },
          },
          Domain: {
            Type: "AWS::ApiGatewayV2::DomainName",
            Properties: {
              DomainName: domainName,
              DomainNameConfigurations: [
                {
                  CertificateArn: { Ref: "Certificate" },
                  EndpointType: "REGIONAL",
                },
              ],
            },
          },
          Mapping: {
            Type: "AWS::ApiGatewayV2::ApiMapping",
            DependsOn: ["Stage"],
            Properties: {
              ApiId: { Ref: "Api" },
              DomainName: { Ref: "Domain" },
              Stage: "live",
            },
          },
        },
      }),
    );

    // Then the API and the domain deploy without them
    assertTrue(stack.getResource("Domain")?.deployed);
    expect(new Set(skippedIds(stack))).toStrictEqual(
      new Set(["Stage", "Mapping"]),
    );
    assertStringIncludes(
      skippedReason(stack, "Stage"),
      "CreateStage requires AutoDeploy: true",
    );
    assertStringIncludes(
      skippedReason(stack, "Mapping"),
      "its Stage is Stage, which was skipped",
    );
  });

  it("skips an imported API with an operation it cannot import", async () => {
    // Given a document proxying one path through a VPC link
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnImportedHttpApiTemplateFactory.make({
        paths: {
          "/orders": {
            get: {
              "x-amazon-apigateway-integration": {
                type: "http_proxy",
                httpMethod: "GET",
                uri: "https://backend.example/orders",
                payloadFormatVersion: "1.0",
                connectionType: "VPC_LINK",
                connectionId: "abc123",
              },
            },
          },
        },
      }),
    );

    // Then the function deploys, and the record points into the document
    assertTrue(stack.getResource("Handler")?.deployed);
    assertStringIncludes(
      skippedReason(stack, "Api"),
      "/x-amazon-apigateway-integration/connectionId",
    );
  });

  it("creates an IAM route without the scopes it was given", async () => {
    // Given scopes on a route IAM decides, where AWS applies none
    const simAws = simAwsInEuWest2();

    // When the template is deployed
    const stack = await deployHttpApi(
      simAws,
      simCfnHttpApiTemplateFactory.make({
        routeProperties: {
          AuthorizationType: "AWS_IAM",
          AuthorizationScopes: ["orders.read"],
        },
      }),
    );

    // Then the route deploys and the scopes are recorded
    assertTrue(stack.getResource("Route1")?.deployed);
    assertIdentical(stack.ignoredProperties[0]?.path, "AuthorizationScopes");
  });
});
