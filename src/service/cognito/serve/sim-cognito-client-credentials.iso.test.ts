import { DeleteResourceServerCommand } from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertResponseStatus,
  assertStringIncludes,
  assertTypeString,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { DEFAULT_SIM_AWS_ACCOUNT_ID } from "../../aws/sim-aws-account.js";
import {
  simCognitoDomainHost,
  simCognitoHosted,
  type SimCognitoHostedSetUp,
  type SimCognitoHostedSetUpOptions,
} from "../../../../test/cognito/federation-fixture.js";
import { triggerFunctionArnIn } from "../../../../test/cognito/trigger-fixture.js";
import {
  claimsAndScopeOverrideHandler,
  recordingTriggerHandler,
} from "../../../../test/cognito/trigger-handler-fixture.js";
import { triggerTokenClaims } from "../../../../test/cognito/trigger-token-fixture.js";

describe("The client credentials grant at a sim Cognito token endpoint", () => {
  const api = "https://api.example.com";
  const functionArn = triggerFunctionArnIn(
    "eu-west-2",
    DEFAULT_SIM_AWS_ACCOUNT_ID,
  );

  /**
   * A pool whose app client signs in as itself, allowed two of the three
   * scopes the pool's API defines.
   */
  async function machineClient(
    options: SimCognitoHostedSetUpOptions = {},
  ): Promise<SimCognitoHostedSetUp> {
    return await simCognitoHosted({
      generateSecret: true,
      oauthFlows: ["client_credentials"],
      resourceServers: { [api]: ["read", "write", "admin"] },
      scopes: [`${api}/read`, `${api}/write`],
      ...options,
    });
  }

  async function postToken(
    setUp: SimCognitoHostedSetUp,
    fields: Record<string, string> = {},
  ): Promise<Response> {
    const credentials = Buffer.from(
      `${setUp.clientId}:${setUp.clientSecret ?? ""}`,
    ).toString("base64");

    return await new SimAwsHttp({ simAws: setUp.simAws }).fetch(
      `https://${simCognitoDomainHost}/oauth2/token`,
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${credentials}`,
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          ...fields,
        }).toString(),
      },
    );
  }

  async function accessTokenClaims(
    response: Response,
  ): Promise<Record<string, unknown>> {
    assertResponseStatus(response, 200, await describeResponse(response));
    const body = (await response.json()) as Record<string, unknown>;
    assertTypeString(body["access_token"]);

    return triggerTokenClaims(body["access_token"]);
  }

  it("gives an application an access token and nothing else", async () => {
    // Given an app client that signs in as itself.
    const setUp = await machineClient();

    // When it asks for a token with one of its scopes.
    const response = await postToken(setUp, { scope: `${api}/read` });

    // Then it gets an access token with no id token or refresh token.
    assertResponseStatus(response, 200, await describeResponse(response));
    const body = (await response.json()) as Record<string, unknown>;
    assertArrayEquals(
      Object.keys(body).toSorted((one, other) => one.localeCompare(other)),
      ["access_token", "expires_in", "token_type"],
    );
    assertIdentical(body["token_type"], "Bearer");
    assertIdentical(body["expires_in"], 3600);

    // And the token stands for the client rather than a user.
    assertTypeString(body["access_token"]);
    const claims = triggerTokenClaims(body["access_token"]);
    assertIdentical(claims["sub"], setUp.clientId);
    assertIdentical(claims["client_id"], setUp.clientId);
    assertIdentical(claims["token_use"], "access");
    assertIdentical(claims["scope"], `${api}/read`);
    assertUndefined(claims["username"]);
  });

  it("grants every custom scope the client allows when none is asked for", async () => {
    // Given an app client allowed two scopes.
    const setUp = await machineClient();

    // When it asks for a token without naming a scope.
    const claims = await accessTokenClaims(await postToken(setUp));

    // Then the token carries both.
    assertIdentical(claims["scope"], `${api}/read ${api}/write`);
  });

  it("leaves out a scope whose resource server is gone", async () => {
    // Given an app client whose resource server has been deleted.
    const setUp = await machineClient();
    await setUp.cognito.deleteResourceServer(
      new DeleteResourceServerCommand({
        UserPoolId: setUp.userPoolId,
        Identifier: api,
      }),
    );

    // When it asks for a token.
    const claims = await accessTokenClaims(await postToken(setUp));

    // Then the token carries no scope.
    assertUndefined(claims["scope"]);
  });

  it("refuses scopes the client cannot have", async () => {
    // Given an app client that is not allowed the admin scope.
    const setUp = await machineClient();
    const refused = [
      [`${api}/admin`, "invalid_grant"],
      [`${api}/delete`, "invalid_scope"],
      ["openid", "invalid_scope"],
    ] as const;

    await Promise.all(
      refused.map(async ([scope, code]) => {
        // When it asks for a scope it cannot have.
        const response = await postToken(setUp, { scope });

        // Then it is refused with the code that says why, naming the scope.
        assertResponseStatus(response, 400, await describeResponse(response));
        const body = (await response.json()) as Record<string, string>;
        assertIdentical(body["error"], code);
        assertStringIncludes(body["error_description"] ?? "", scope);
      }),
    );
  });

  it("refuses a client that is not allowed the grant", async () => {
    // Given an app client that signs people in.
    const setUp = await machineClient({ oauthFlows: ["code"] });

    // When it asks for a token of its own.
    const response = await postToken(setUp);

    // Then it is refused.
    assertResponseStatus(response, 400, await describeResponse(response));
    const body = (await response.json()) as Record<string, string>;
    assertIdentical(body["error"], "unauthorized_client");
  });

  it("runs a V3_0 token trigger with no user in the event", async () => {
    // Given a pool whose token trigger takes the V3_0 event, and records it.
    const events: unknown[] = [];
    const setUp = await machineClient({
      triggers: {
        PreTokenGenerationConfig: {
          LambdaArn: functionArn,
          LambdaVersion: "V3_0",
        },
      },
      handler: recordingTriggerHandler(events),
    });

    // When an application gets a token, passing metadata along.
    await accessTokenClaims(
      await postToken(setUp, {
        scope: `${api}/read`,
        aws_client_metadata: JSON.stringify({ tenant: "acme" }),
      }),
    );

    // Then the function is told which client asked and for what.
    assertArrayLength(events, 1);
    assertObjectEquals(events[0], {
      version: "3",
      triggerSource: "TokenGeneration_ClientCredentials",
      region: "eu-west-2",
      userPoolId: setUp.userPoolId,
      userName: "ClientCredentials",
      callerContext: {
        awsSdkVersion: "aws-sdk-unknown-unknown",
        clientId: setUp.clientId,
      },
      request: {
        userAttributes: {},
        groupConfiguration: null,
        scopes: [`${api}/read`],
        clientMetadata: { tenant: "acme" },
      },
      response: { claimsAndScopeOverrideDetails: null },
    });
  });

  it("puts what a V3_0 token trigger adds on the token", async () => {
    // Given a token trigger that adds a claim and swaps a scope.
    const setUp = await machineClient({
      triggers: {
        PreTokenGenerationConfig: {
          LambdaArn: functionArn,
          LambdaVersion: "V3_0",
        },
      },
      handler: claimsAndScopeOverrideHandler({
        accessTokenGeneration: {
          claimsToAddOrOverride: { tenant: "acme", limits: { orders: 5 } },
          scopesToAdd: ["orders:bulk"],
          scopesToSuppress: [`${api}/write`],
        },
      }),
    });

    // When an application gets a token.
    const claims = await accessTokenClaims(await postToken(setUp));

    // Then the token carries the changes.
    assertIdentical(claims["tenant"], "acme");
    assertObjectEquals(claims["limits"], { orders: 5 });
    assertIdentical(claims["scope"], `${api}/read orders:bulk`);
  });

  it("does not run an older token trigger", async () => {
    // Given a pool whose token trigger takes the V2_0 event.
    const events: unknown[] = [];
    const setUp = await machineClient({
      triggers: {
        PreTokenGenerationConfig: {
          LambdaArn: functionArn,
          LambdaVersion: "V2_0",
        },
      },
      handler: recordingTriggerHandler(events),
    });

    // When an application gets a token.
    const response = await postToken(setUp);

    // Then it gets one without the function being invoked.
    assertResponseStatus(response, 200, await describeResponse(response));
    assertArrayEmpty(events);
  });

  it("refuses client metadata that is not a JSON object of strings", async () => {
    // Given an app client that signs in as itself.
    const setUp = await machineClient();
    assertNonNullable(setUp.clientSecret);

    await Promise.all(
      ["tenant=acme", "[]", '{"context":{"toString":null}}'].map(
        async (metadata) => {
          // When it sends metadata of another shape.
          const response = await postToken(setUp, {
            aws_client_metadata: metadata,
          });

          // Then the request is refused.
          assertResponseStatus(response, 400, await describeResponse(response));
          const body = (await response.json()) as Record<string, string>;
          assertIdentical(body["error"], "invalid_request");
        },
      ),
    );
  });
});
