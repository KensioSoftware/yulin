import {
  assertArrayEmpty,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import {
  authorizerPolicy,
  connectRefusal,
  type GuardedWebSocketApi,
  lambdaGuardedApi,
} from "../../../../../../test/apigatewayv2/web-socket-authorizer.js";

describe("A WebSocket API authorizer that cannot answer", () => {
  const allow = authorizerPolicy("Allow", "*");
  const allowed = { principalId: "client", policyDocument: allow };

  async function assertRefused(
    guarded: GuardedWebSocketApi,
    statusCode: number,
    message: string,
  ): Promise<void> {
    const error = await connectRefusal(guarded);
    assertIdentical(error.statusCode, statusCode);
    expect(JSON.parse(error.body)).toMatchObject({ message });
  }

  it.each<[string, unknown]>([
    ["nothing", undefined],
    ["null", null],
    ["a string", "Allow"],
    ["a list", [allowed]],
    ["an empty object", {}],
    ["a simple response", { isAuthorized: true }],
    ["no principalId", { policyDocument: allow }],
    ["a numeric principalId", { ...allowed, principalId: 1 }],
    ["no policyDocument", { principalId: "client" }],
    ["a policy in JSON", { ...allowed, policyDocument: JSON.stringify(allow) }],
    [
      "a policy with an unknown effect",
      { ...allowed, policyDocument: authorizerPolicy("Maybe", "*") },
    ],
    [
      "a policy with no statement",
      { ...allowed, policyDocument: { Version: "2012-10-17" } },
    ],
    ["a nested context", { ...allowed, context: { user: { id: 1 } } }],
    ["a null in its context", { ...allowed, context: { user: null } }],
    ["a string for its context", { ...allowed, context: "user" }],
  ])("refuses the client when it returns %s", async (_name, answer) => {
    // Given an authorizer whose answer API Gateway cannot use
    const guarded = await lambdaGuardedApi({ handler: () => answer });

    // When a client connects, then it is refused
    await assertRefused(guarded, 500, "");
  });

  it("refuses the client when its function throws", async () => {
    // Given an authorizer whose function fails
    const guarded = await lambdaGuardedApi({
      handler: () => {
        throw new Error("Token service unavailable");
      },
    });

    // When a client connects, then it is refused, and told nothing about why
    await assertRefused(guarded, 500, "");
  });

  it.each<[string, () => unknown]>([
    [
      "fails with",
      (): never => {
        throw new Error("Unauthorized");
      },
    ],
    ["returns", (): unknown => ({ errorMessage: "Unauthorized" })],
  ])(
    "answers 401 when its function %s Unauthorized",
    async (_name, handler) => {
      // Given a function that does not know the client, and answers as AWS's
      // sample does
      const guarded = await lambdaGuardedApi({ handler });

      // When a client connects, then it is refused with a 401
      await assertRefused(guarded, 401, "Unauthorized");
    },
  );

  it("refuses the client when the API may not invoke its function", async () => {
    // Given an authorizer whose function grants the API nothing
    const guarded = await lambdaGuardedApi({ invokePermission: false });

    // When a client connects, then the function never runs
    await assertRefused(guarded, 500, "");
    assertArrayEmpty(guarded.asked);
  });

  it("needs more than a permission for the $connect route", async () => {
    // Given an authorizer whose function grants the API its route alone
    const guarded = await lambdaGuardedApi({ invokePermission: false });
    const { api, simAws } = guarded;
    const { accountId, regionName } = api.accountRegionScope;
    await simAws.lambda().addPermission({
      input: {
        FunctionName: "chat-authorizer",
        StatementId: "route-invoke",
        Action: "lambda:InvokeFunction",
        Principal: "apigateway.amazonaws.com",
        SourceArn: `arn:aws:execute-api:${regionName}:${accountId}:${api.apiId}/*/$connect`,
      },
    });

    // When a client connects, then the function never runs
    await assertRefused(guarded, 500, "");
    assertArrayEmpty(guarded.asked);
  });

  it("refuses the client once its function is deleted", async () => {
    // Given an authorizer whose function has gone
    const guarded = await lambdaGuardedApi();
    await guarded.simAws
      .lambda()
      .deleteFunction({ input: { FunctionName: "chat-authorizer" } });

    // When a client connects, then it is refused
    await assertRefused(guarded, 500, "");
  });

  it("refuses the client once the authorizer is deleted", async () => {
    // Given a $connect route whose authorizer has gone
    const guarded = await lambdaGuardedApi();
    const { api, authorizerId, simAws } = guarded;
    await simAws.apiGatewayV2().deleteAuthorizer({
      input: { ApiId: api.apiId, AuthorizerId: authorizerId },
    });
    assertUndefined(api.authorizers.find(authorizerId));

    // When a client connects, then it is refused
    await assertRefused(guarded, 500, "");
  });
});
