import {
  CreateRoleCommand,
  PutRolePolicyCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import {
  assertIdentical,
  assertStringIncludes,
  assertTrue,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  connectRefusal,
  connectToStage,
  type GuardedWebSocketApi,
  iamGuardedApi,
  tokenHeaders,
} from "../../../../../../test/apigatewayv2/web-socket-authorizer.js";
import {
  presignAwsUrl,
  signAwsRequest,
  type SignAwsRequestCredentials,
} from "../../../../../../test/sigv4/sign-aws-request.js";
import { createSigner } from "../../../../../../test/sigv4/sim-signer.js";
import { SimAwsHttp } from "../../../../../serve/http/sim-aws-http.js";
import { simAwsCallerHeaderName } from "../../../../iam/request/sim-aws-caller-header.js";
import { simIamPolicyDocumentFactory } from "../../../../iam/policy/sim-iam-policy-document.factory.js";

describe("Authorizing a WebSocket client with IAM", () => {
  interface RoleInput {
    readonly accountId?: string;
    readonly effect?: "Allow" | "Deny";
    readonly action?: string;
    readonly resource: string;
  }

  function connectArn({ api }: GuardedWebSocketApi, stage = "dev"): string {
    const { accountId, regionName } = api.accountRegionScope;

    return `arn:aws:execute-api:${regionName}:${accountId}:${api.apiId}/${stage}/$connect`;
  }

  /** Create a Role with one statement, in the API's Account by default. */
  async function roleWith(
    { simAws, api }: GuardedWebSocketApi,
    {
      accountId = api.accountRegionScope.accountId,
      effect = "Allow",
      action = "execute-api:Invoke",
      resource,
    }: RoleInput,
  ): Promise<string> {
    const iam = simAws.account(accountId).iam();
    const { Role } = await iam.createRole(
      new CreateRoleCommand({
        RoleName: "ChatClient",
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
        RoleName: "ChatClient",
        PolicyName: "Connect",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Effect: effect, Action: action, Resource: resource },
        }),
      }),
    );

    return Role.Arn;
  }

  /** Credentials of a new user, allowed the `$connect` route. */
  async function allowedSigner(
    guarded: GuardedWebSocketApi,
  ): Promise<SignAwsRequestCredentials> {
    const iam = guarded.simAws
      .account(guarded.api.accountRegionScope.accountId)
      .iam();
    const credentials = await createSigner(iam);
    const PolicyDocument = simIamPolicyDocumentFactory.make({
      Statement: {
        Action: "execute-api:Invoke",
        Resource: connectArn(guarded),
      },
    });
    await iam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "Signer",
        PolicyName: "Connect",
        PolicyDocument,
      }),
    );

    return credentials;
  }

  /** Try to connect as a Role, and give back what the refusal said. */
  async function refusedMessage(
    guarded: GuardedWebSocketApi,
    roleArn: string,
  ): Promise<string> {
    const error = await connectRefusal(guarded, {
      headers: { [simAwsCallerHeaderName]: roleArn },
    });
    assertIdentical(error.statusCode, 403);

    return (JSON.parse(error.body) as { message: string }).message;
  }

  it("refuses a client that did not sign", async () => {
    // Given an API whose $connect route is behind IAM
    const guarded = await iamGuardedApi();

    // When a client connects with a token and no signature
    const error = await connectRefusal(guarded, { headers: tokenHeaders });

    // Then it is told what is missing
    assertIdentical(error.statusCode, 403);
    expect(JSON.parse(error.body)).toStrictEqual({
      message: "Missing Authentication Token",
      connectionId: expect.any(String) as string,
      requestId: expect.any(String) as string,
    });
  });

  it("admits a request signed by a user allowed the route", async () => {
    // Given a user allowed execute-api:Invoke on the $connect route
    const guarded = await iamGuardedApi();
    const credentials = await allowedSigner(guarded);

    // When it connects with a signed request
    const { request } = await signAwsRequest({
      url: `https://${guarded.api.hostname}/dev`,
      service: "execute-api",
      credentials,
    });
    const socket = await connectToStage(guarded, {
      headers: Object.fromEntries(request.headers),
    });
    await socket.send("hello");
    await socket.close();

    // Then every event of the connection names the user
    const { accountId } = guarded.api.accountRegionScope;
    expect(
      guarded.events.map(({ requestContext }) => [
        requestContext.eventType,
        requestContext.identity,
      ]),
    ).toStrictEqual(
      ["CONNECT", "MESSAGE", "DISCONNECT"].map((eventType) => [
        eventType,
        expect.objectContaining({
          accessKey: credentials.accessKeyId,
          accountId,
          userArn: `arn:aws:iam::${accountId}:user/Signer`,
          sourceIp: expect.any(String) as string,
        }) as object,
      ]),
    );
  });

  it("admits a presigned URL, as a browser would open one", async () => {
    // Given a user allowed the route
    const guarded = await iamGuardedApi();
    const credentials = await allowedSigner(guarded);

    // When a client opens a wss:// URL the user presigned
    const url = await presignAwsUrl({
      url: `${guarded.api.apiEndpoint}/dev`,
      credentials,
    });
    const socket = await new SimAwsHttp({
      simAws: guarded.simAws,
    }).connectWebSocket(url);

    // Then it is connected
    assertIdentical(url.protocol, "wss:");
    assertTrue(socket.isOpen);
  });

  it.each<
    [string, (guarded: GuardedWebSocketApi) => Omit<RoleInput, "effect">]
  >([
    ["another stage", (api) => ({ resource: connectArn(api, "prod") })],
    [
      "another route",
      (api) => ({
        resource: connectArn(api).replace("$connect", "$default"),
      }),
    ],
    [
      "another action",
      () => ({ resource: "*", action: "execute-api:ManageConnections" }),
    ],
  ])("refuses a caller allowed %s", async (_name, input) => {
    // Given a Role whose policy does not cover the $connect route
    const guarded = await iamGuardedApi();
    const roleArn = await roleWith(guarded, input(guarded));

    // When it connects
    const message = await refusedMessage(guarded, roleArn);

    // Then the message names the route, with the Account mostly masked
    const { accountId, regionName } = guarded.api.accountRegionScope;
    assertIdentical(
      message,
      `User: ${roleArn} is not authorized to perform: execute-api:Invoke on ` +
        `resource: arn:aws:execute-api:${regionName}:` +
        `********${accountId.slice(-4)}:${guarded.api.apiId}/dev/$connect ` +
        `because no identity-based policy allows the execute-api:Invoke action`,
    );
  });

  it("refuses a caller its own policy denies", async () => {
    // Given a Role denied every route
    const guarded = await iamGuardedApi();
    const roleArn = await roleWith(guarded, { effect: "Deny", resource: "*" });

    // When it connects
    const message = await refusedMessage(guarded, roleArn);

    // Then the message says the policy denied it
    assertStringIncludes(
      message,
      "with an explicit deny in an identity-based policy",
    );
  });

  it("refuses a caller from another Account", async () => {
    // Given a Role in another Account, allowed everything there
    const guarded = await iamGuardedApi();
    const roleArn = await roleWith(guarded, {
      accountId: "222222222222",
      resource: "*",
    });

    // When it connects
    const message = await refusedMessage(guarded, roleArn);

    // Then the API's own Account has granted it nothing
    assertStringIncludes(message, "because no resource-based policy allows");
  });

  it("explains a refusal by a service control policy", async () => {
    // Given a Role its own policy allows, in an Account that may not connect
    const guarded = await iamGuardedApi();
    const roleArn = await roleWith(guarded, { resource: "*" });
    guarded.simAws
      .organizations()
      .attachServiceControlPolicy(guarded.api.accountRegionScope.accountId, {
        Version: "2012-10-17",
        Statement: {
          Effect: "Deny",
          Action: "execute-api:Invoke",
          Resource: "*",
        },
      });

    // When it connects
    const message = await refusedMessage(guarded, roleArn);

    // Then the message says what refused it
    assertStringIncludes(message, "service control policy");
  });
});
