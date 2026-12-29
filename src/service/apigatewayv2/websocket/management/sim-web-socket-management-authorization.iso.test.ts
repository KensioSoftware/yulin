import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimSdk } from "../../../../sdk/sim-sdk.js";
import type { SimAwsWebSocket } from "../../../../serve/http/web-socket/sim-aws-web-socket.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { simWebSocketConnectedClientFactory } from "../connection/sim-web-socket-connected-client.factory.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Who may manage the connections of a sim WebSocket API", () => {
  const apiAccountId = "888888888888";
  const postResource = "dev/POST/@connections/{connectionId}";

  interface Chat {
    readonly api: SimWebSocketApi;
    readonly socket: SimAwsWebSocket;
    readonly connectionId: string;
  }

  async function chat(simAws: SimAws): Promise<Chat> {
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    return {
      api,
      ...(await simWebSocketConnectedClientFactory.make({}, { simAws, api })),
    };
  }

  /** Create a Role in an Account, allowed one action on one resource. */
  async function roleAllowing(
    simAws: SimAws,
    accountId: string,
    action: string,
    resource: string,
  ): Promise<string> {
    const iam = simAws.account(accountId).iam();
    const { Role } = await iam.createRole(
      new CreateRoleCommand({
        RoleName: "Broadcaster",
        AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Principal: { AWS: `arn:aws:iam::${accountId}:root` },
            Action: "sts:AssumeRole",
          },
        }),
      }),
    );
    await iam.putRolePolicy(
      new PutRolePolicyCommand({
        RoleName: "Broadcaster",
        PolicyName: "Broadcast",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: action, Resource: resource },
        }),
      }),
    );

    return Role.Arn;
  }

  /** Post to a connection as a Role, through an intercepted client. */
  async function postAs(
    simAws: SimAws,
    roleArn: string,
    { api, connectionId }: Chat,
  ): Promise<void> {
    using simSdk = new SimSdk({ simAws });
    const client = new ApiGatewayManagementApiClient({
      region: "us-east-1",
      endpoint: `https://${api.hostname}/dev`,
    });
    simSdk.intercept(client);

    await simAws.runAs({ kind: "arn", arn: roleArn }, async () => {
      await client.send(
        new PostToConnectionCommand({
          ConnectionId: connectionId,
          Data: "hello",
        }),
      );
    });
  }

  it("admits the policy CDK's grantManagementApiAccess writes", async () => {
    // Given a Role with the policy CDK synthesizes for
    // stage.grantManagementApiAccess(role)
    const simAws = new SimAws();
    const connected = await chat(simAws);
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "broadcaster",
      template: {
        Resources: {
          Role: {
            Type: "AWS::IAM::Role",
            Properties: {
              RoleName: "Broadcaster",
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
          RoleDefaultPolicy: {
            Type: "AWS::IAM::Policy",
            Properties: {
              PolicyName: "RoleDefaultPolicy",
              PolicyDocument: {
                Version: "2012-10-17",
                Statement: [
                  {
                    Action: "execute-api:ManageConnections",
                    Effect: "Allow",
                    Resource: {
                      "Fn::Join": [
                        "",
                        [
                          "arn:",
                          { Ref: "AWS::Partition" },
                          `:execute-api:us-east-1:${apiAccountId}:`,
                          `${connected.api.apiId}/dev/*/@connections/*`,
                        ],
                      ],
                    },
                  },
                ],
              },
              Roles: [{ Ref: "Role" }],
            },
          },
        },
      },
    });
    await stack.waitForDeployComplete();

    // When the Role posts to a connection
    await postAs(
      simAws,
      `arn:aws:iam::${apiAccountId}:role/Broadcaster`,
      connected,
    );

    // Then the client receives it
    expect(connected.socket.messages).toStrictEqual(["hello"]);
  });

  it.each([
    ["every connection of the API", "dev/POST/@connections/*"],
    ["the placeholder itself", postResource],
    ["the whole API", "*"],
  ])("admits a policy naming %s", async (_name, resourcePath) => {
    // Given a Role whose policy names the connections that way
    const simAws = new SimAws();
    const connected = await chat(simAws);
    const roleArn = await roleAllowing(
      simAws,
      apiAccountId,
      "execute-api:ManageConnections",
      `arn:aws:execute-api:us-east-1:${apiAccountId}:${connected.api.apiId}/${resourcePath}`,
    );

    // When the Role posts to a connection
    await postAs(simAws, roleArn, connected);

    // Then the client receives it
    expect(connected.socket.messages).toStrictEqual(["hello"]);
  });

  it.each([
    [
      "another action",
      "execute-api:Invoke",
      (): string => "dev/POST/@connections/*",
    ],
    [
      "another method",
      "execute-api:ManageConnections",
      (): string => "dev/GET/@connections/*",
    ],
    [
      "another stage",
      "execute-api:ManageConnections",
      (): string => "prod/POST/@connections/*",
    ],
    [
      "no connection",
      "execute-api:ManageConnections",
      (): string => "dev/POST/@connections",
    ],
    [
      "one connection id",
      "execute-api:ManageConnections",
      (connectionId: string): string => `dev/POST/@connections/${connectionId}`,
    ],
  ])("refuses a policy naming %s", async (_name, action, resourcePath) => {
    // Given a Role whose policy does not cover posting to the connection
    const simAws = new SimAws();
    const connected = await chat(simAws);
    const { api, connectionId, socket } = connected;
    const apiArn = `arn:aws:execute-api:us-east-1:${apiAccountId}:${api.apiId}`;
    const roleArn = await roleAllowing(
      simAws,
      apiAccountId,
      action,
      `${apiArn}/${resourcePath(connectionId)}`,
    );

    // When the Role posts to the connection
    const error = await assertThrowsErrorAsync(async () =>
      postAs(simAws, roleArn, connected),
    );

    // Then it is refused, and told what the policy has to name
    assertIdentical(error.name, "ForbiddenException");
    assertIdentical(
      error.message,
      `User: ${roleArn} is not authorized to perform: ` +
        `execute-api:ManageConnections on resource: ` +
        `${apiArn}/${postResource}`,
    );
    expect(error).toMatchObject({ $metadata: { httpStatusCode: 403 } });
    expect(socket.messages).toStrictEqual([]);
  });

  it("refuses an unknown connection for its caller first", async () => {
    // Given a Role allowed nothing on the API
    const simAws = new SimAws();
    const { api, socket } = await chat(simAws);
    const roleArn = await roleAllowing(simAws, apiAccountId, "s3:*", "*");

    // When it posts to a connection that does not exist
    const error = await assertThrowsErrorAsync(async () =>
      postAs(simAws, roleArn, { api, socket, connectionId: "missing=" }),
    );

    // Then it does not learn that the connection is missing
    assertIdentical(error.name, "ForbiddenException");
  });

  it("evaluates a caller from another Account against the API the endpoint names", async () => {
    // Given a Role in another Account, allowed every connection
    const simAws = new SimAws();
    const connected = await chat(simAws);
    const roleArn = await roleAllowing(
      simAws,
      "222222222222",
      "execute-api:ManageConnections",
      "*",
    );

    // When it posts to a connection of the API
    const error = await assertThrowsErrorAsync(async () =>
      postAs(simAws, roleArn, connected),
    );

    // Then the request reached that API, and its Account has granted nothing
    assertIdentical(error.name, "ForbiddenException");
    assertIdentical(
      error.message,
      `User: ${roleArn} is not authorized to perform: ` +
        `execute-api:ManageConnections on resource: ` +
        `arn:aws:execute-api:us-east-1:${apiAccountId}:` +
        `${connected.api.apiId}/${postResource}`,
    );
  });

  it("explains a refusal by a service control policy", async () => {
    // Given an API whose Account may not manage connections
    const simAws = new SimAws();
    const connected = await chat(simAws);
    const roleArn = await roleAllowing(
      simAws,
      apiAccountId,
      "execute-api:ManageConnections",
      "*",
    );
    simAws.organizations().attachServiceControlPolicy(apiAccountId, {
      Version: "2012-10-17",
      Statement: {
        Effect: "Deny",
        Action: "execute-api:ManageConnections",
        Resource: "*",
      },
    });

    // When a Role its own policy allows posts to a connection
    const error = await assertThrowsErrorAsync(async () =>
      postAs(simAws, roleArn, connected),
    );

    // Then the message says what refused it
    assertStringIncludes(error.message, "service control policy");
  });
});
