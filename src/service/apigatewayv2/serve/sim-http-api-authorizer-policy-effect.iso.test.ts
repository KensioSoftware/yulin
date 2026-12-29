import {
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiLambdaProxyFactory } from "../api/sim-http-api-lambda-proxy.factory.js";

describe("When a sim HTTP API Lambda authorizer answers a policy", () => {
  const invoke = { Action: "execute-api:Invoke", Resource: "*" };

  /**
   * Request a route whose authorizer returns these policy statements.
   */
  async function requestWith(
    statements: readonly unknown[],
  ): Promise<{ response: Response; invocations: number }> {
    const simAws = new SimAws();
    let invocations = 0;
    const api = await simHttpApiLambdaProxyFactory.make(
      {
        routeKeys: ["GET /account"],
        handler: (): string => {
          invocations += 1;
          return "account";
        },
        requestAuthorizer: {
          functionName: "session-authorizer",
          handler: (): unknown => ({
            principalId: "user-1",
            policyDocument: { Version: "2012-10-17", Statement: statements },
          }),
          identitySource: ["$request.header.cookie"],
          enableSimpleResponses: false,
          invokePermission: true,
        },
      },
      simAws,
    );
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({ input: `${api.apiEndpoint}/account` }).toString(),
      { headers: { cookie: "session=valid" } },
    );

    return { response, invocations };
  }

  it.each([
    ["a wrongly cased Effect", { ...invoke, Effect: "deny" }],
    ["an unknown Effect", { ...invoke, Effect: "Refuse" }],
    ["no Effect", invoke],
    ["no Resource", { Effect: "Deny", Action: "execute-api:Invoke" }],
  ])("answers 500 for a statement with %s", async (_case, statement) => {
    // Given an authorizer meaning to refuse the request, whose policy holds a
    // malformed statement beside a valid Allow.
    const statements = [{ ...invoke, Effect: "Allow" }, statement];

    // When the route is requested.
    const { response, invocations } = await requestWith(statements);

    // Then the policy is unusable and the integration never runs.
    assertResponseStatus(response, 500, await describeResponse(response));
    expect(await response.json()).toStrictEqual({
      message: "Internal Server Error",
    });
    assertIdentical(invocations, 0);
  });

  it.each([
    ["Allow", 200, 1],
    ["Deny", 403, 0],
  ])("reads a valid %s as a %i", async (effect, status, expected) => {
    // Given an authorizer returning a well-formed policy.
    const statements = [{ ...invoke, Effect: effect }];

    // When the route is requested.
    const { response, invocations } = await requestWith(statements);

    // Then the policy decides whether the request reaches the integration.
    assertResponseStatus(response, status, await describeResponse(response));
    assertIdentical(invocations, expected);
  });
});
