import {
  assertIdentical,
  assertResponseStatus,
  describeResponse,
} from "@kensio/smartass";
import { describe, expect, it } from "vitest";

import { SimAwsHttp } from "../../../serve/http/sim-aws-http.js";
import { SimAwsLocalUrl } from "../../../serve/http/url/sim-aws-local-url.js";
import { SimAws } from "../../aws/sim-aws.js";
import { simRestApiLambdaProxyFactory } from "../api/sim-rest-api-lambda-proxy.factory.js";

describe("When a sim REST API Lambda authorizer answers a policy", () => {
  const invoke = { Action: "execute-api:Invoke", Resource: "*" };

  /**
   * Request a method whose authorizer returns these policy statements.
   */
  async function requestWith(
    statements: readonly unknown[],
  ): Promise<{ response: Response; invocations: number }> {
    const simAws = new SimAws();
    let invocations = 0;
    const restApi = await simRestApiLambdaProxyFactory.make(
      {
        handler: (): unknown => {
          invocations += 1;
          return { statusCode: 200, body: "orders" };
        },
        authorizerHandler: (): unknown => ({
          principalId: "user-1",
          policyDocument: { Version: "2012-10-17", Statement: statements },
        }),
      },
      simAws,
    );
    const response = await new SimAwsHttp({ simAws }).fetch(
      new SimAwsLocalUrl({
        input: `${restApi.invokeUrl("prod")}/orders`,
      }).toString(),
      { headers: { authorization: "Bearer session-1" } },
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

    // When the method is requested.
    const { response, invocations } = await requestWith(statements);

    // Then the policy is unusable and the integration never runs.
    assertResponseStatus(response, 500, await describeResponse(response));
    expect(await response.json()).toStrictEqual({
      message: "Internal server error",
    });
    assertIdentical(invocations, 0);
  });

  it.each([
    ["Allow", 200, 1],
    ["Deny", 403, 0],
  ])("reads a valid %s as a %i", async (effect, status, expected) => {
    // Given an authorizer returning a well-formed policy.
    const statements = [{ ...invoke, Effect: effect }];

    // When the method is requested.
    const { response, invocations } = await requestWith(statements);

    // Then the policy decides whether the request reaches the integration.
    assertResponseStatus(response, status, await describeResponse(response));
    assertIdentical(invocations, expected);
  });
});
