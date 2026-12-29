import { faker } from "@faker-js/faker/locale/en";
import {
  CreateAccessKeyCommand,
  CreateUserCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import {
  assertIdentical,
  assertResponseStatus,
  assertTrue,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  signAwsRequest,
  type SignAwsRequestCredentials,
} from "../../../../../test/sigv4/sign-aws-request.js";
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../../serve/http/url/sim-aws-local-url.js";
import type { SimAwsWebSocket } from "../../../../serve/http/web-socket/sim-aws-web-socket.js";
import { SimFixedClock } from "../../../../util/clock/sim-clock.js";
import { simHttpApiLambdaProxyFactory } from "../../api/sim-http-api-lambda-proxy.factory.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { simWebSocketConnectedClientFactory } from "../connection/sim-web-socket-connected-client.factory.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";
import { simWebSocketApiLambdaProxyFactory } from "../sim-web-socket-api-lambda-proxy.factory.js";

describe("Managing sim WebSocket connections with signed requests", () => {
  interface Chat {
    readonly simAws: SimAws;
    readonly api: SimWebSocketApi;
    readonly socket: SimAwsWebSocket;
    readonly connectionId: string;
    readonly credentials: SignAwsRequestCredentials;
  }

  /** The access key of a User with one identity policy. */
  async function signingUser(
    simAws: SimAws,
    condition: object = {},
  ): Promise<SignAwsRequestCredentials> {
    const iam = simAws.iam();
    const username = faker.internet.username();
    await iam.createUser(new CreateUserCommand({ UserName: username }));
    await iam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: username,
        PolicyName: "ManageConnections",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Action: "execute-api:ManageConnections",
            Resource: "*",
            ...condition,
          },
        }),
      }),
    );
    const { AccessKey } = await iam.createAccessKey(
      new CreateAccessKeyCommand({ UserName: username }),
    );

    return {
      accessKeyId: AccessKey.AccessKeyId,
      secretAccessKey: AccessKey.SecretAccessKey,
    };
  }

  async function chat(simAws = new SimAws()): Promise<Chat> {
    const api = await simWebSocketApiLambdaProxyFactory.make({}, simAws);

    return {
      simAws,
      api,
      ...(await simWebSocketConnectedClientFactory.make(
        { userAgent: "chat-client/1.0" },
        { simAws, api },
      )),
      credentials: await signingUser(simAws),
    };
  }

  /** Sign a request to a path of the API, and serve it. */
  async function signed(
    { simAws, api, credentials }: Chat,
    method: string,
    path: string,
    body?: string,
  ): Promise<Response> {
    const { request } = await signAwsRequest({
      url: new SimAwsLocalUrl({
        input: `https://${api.hostname}${path}`,
      }).toString(),
      credentials,
      method,
      service: "execute-api",
      region: "us-east-1",
      signingDate: simAws.now(),
      ...(body !== undefined && { body }),
    });

    return await new SimAwsHttp({ simAws }).handleRequest(request);
  }

  function connectionPath(connectionId: string): string {
    return `/dev/@connections/${encodeURIComponent(connectionId)}`;
  }

  it("posts to a connection", async () => {
    // Given a connected client
    const connected = await chat();
    const message = faker.lorem.sentence();

    // When a signed POST carries a message to its connection
    const response = await signed(
      connected,
      "POST",
      connectionPath(connected.connectionId),
      message,
    );

    // Then the client receives it, and the answer is empty
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.text(), "");
    expect(connected.socket.messages).toStrictEqual([message]);
  });

  it("reads a connection", async () => {
    // Given a client that connected at a known instant
    const connectedAt = "2026-03-01T09:00:00.000Z";
    const clock = new SimFixedClock(new Date(connectedAt));
    const connected = await chat(new SimAws({ clock }));

    // When a signed GET asks for its connection
    const response = await signed(
      connected,
      "GET",
      connectionPath(connected.connectionId),
    );

    // Then it is described in the shape the SDK reads
    assertResponseStatus(response, 200, await describeResponse(response));
    expect(await response.json()).toStrictEqual({
      connectedAt,
      identity: { sourceIp: "127.0.0.1", userAgent: "chat-client/1.0" },
      lastActiveAt: connectedAt,
    });
  });

  it("deletes a connection", async () => {
    // Given a connected client
    const connected = await chat();

    // When a signed DELETE names its connection
    const response = await signed(
      connected,
      "DELETE",
      connectionPath(connected.connectionId),
    );

    // Then the connection closes
    assertResponseStatus(response, 204, await describeResponse(response));
    assertIdentical(connected.socket.closed?.code, 1000);
  });

  it("reads a path whose @ is encoded too", async () => {
    // Given a connected client
    const connected = await chat();

    // When the whole path is URL-encoded
    const response = await signed(
      connected,
      "GET",
      connectionPath(connected.connectionId).replace("@", "%40"),
    );

    // Then it names the same connection
    assertResponseStatus(response, 200, await describeResponse(response));
  });

  it.each([
    ["unknown", "missing%3D"],
    ["badly encoded", "missing%zz"],
  ])("answers 410 for a connection id that is %s", async (_name, id) => {
    // Given an API with no such connection
    const connected = await chat();

    // When a signed POST names it
    const response = await signed(
      connected,
      "POST",
      `/dev/@connections/${id}`,
      "hello",
    );

    // Then it has gone, under the name an SDK reads
    assertResponseStatus(response, 410, await describeResponse(response));
    assertIdentical(response.headers.get("x-amzn-errortype"), "GoneException");
  });

  it.each([
    ["with no connection id", "GET", (): string => "/dev/@connections"],
    [
      "with a path beyond the connection",
      "GET",
      (id: string): string => `${connectionPath(id)}/messages`,
    ],
    ["with another method", "PUT", connectionPath],
  ])("refuses a request %s", async (_name, method, path) => {
    // Given a connected client
    const connected = await chat();

    // When a signed request asks for something the API does not offer
    const response = await signed(
      connected,
      method,
      path(connected.connectionId),
    );

    // Then it is forbidden
    assertResponseStatus(response, 403, await describeResponse(response));
    assertIdentical(
      response.headers.get("x-amzn-errortype"),
      "ForbiddenException",
    );
    assertTrue(connected.socket.isOpen);
  });

  it("refuses an unsigned request", async () => {
    // Given a connected client
    const { simAws, api, connectionId, socket } = await chat();

    // When a request carrying no credentials posts to its connection
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({
        input: `https://${api.hostname}${connectionPath(connectionId)}`,
      }).toString(),
      { method: "POST", body: "hello" },
    );

    // Then nobody was allowed to
    assertResponseStatus(response, 403, await describeResponse(response));
    expect(socket.messages).toStrictEqual([]);
  });

  it("evaluates a policy on the address a request came from", async () => {
    // Given a User who may manage connections from one network
    const connected = await chat();
    const credentials = await signingUser(connected.simAws, {
      Condition: { IpAddress: { "aws:SourceIp": "203.0.113.0/24" } },
    });

    // When they sign a request from somewhere else
    const response = await signed(
      { ...connected, credentials },
      "GET",
      connectionPath(connected.connectionId),
    );

    // Then it is refused
    assertResponseStatus(response, 403, await describeResponse(response));
  });

  it("leaves other paths of a WebSocket API unserved", async () => {
    // Given a WebSocket API
    const connected = await chat();

    // When an ordinary request asks for its stage
    const response = await signed(connected, "GET", "/dev");

    // Then there is nothing there over HTTP
    assertResponseStatus(response, 404, await describeResponse(response));
  });

  it("leaves a route of an HTTP API that looks the same alone", async () => {
    // Given an HTTP API with its own route at the same path
    const simAws = new SimAws();
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["GET /dev/@connections/{id}"],
        handler: (): string => "mine",
      },
      simAws,
    );

    // When a request asks for it
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({
        input: `${api.apiEndpoint}/dev/@connections/1`,
      }).toString(),
    );

    // Then the route answers
    assertResponseStatus(response, 200, await describeResponse(response));
    assertIdentical(await response.json(), "mine");
  });
});
