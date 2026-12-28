import { DescribeUserPoolCommand } from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEmpty,
  assertObjectEquals,
  assertStringIncludes,
  assertTypeString,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deployFailure,
  deploySuccess,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/cognito/cfn-deploy.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

describe("sim Cognito UserAttributeUpdateSettings in a template", () => {
  function pool(name: string): SimCfnTemplateValueRecord {
    return {
      AppPool: {
        Type: "AWS::Cognito::UserPool",
        Properties: {
          AutoVerifiedAttributes: ["email"],
          UserAttributeUpdateSettings: {
            AttributesRequireVerificationBeforeUpdate: [name],
          },
        },
      },
    };
  }

  it("deploys what CDK writes for keepOriginal", async () => {
    // Given a template keeping the original email until a new one is verified.
    const simAws = simAwsInEuWest2();

    // When it is deployed.
    const stack = await deploySuccess(simAws, pool("email"), {
      PoolId: { Value: { Ref: "AppPool" } },
    });

    // Then the pool has the setting, and nothing was left out of it.
    const UserPoolId = stack.outputs.get("PoolId")?.value;

    assertTypeString(UserPoolId);

    const described = await simAws
      .cognitoIdentityProvider()
      .describeUserPool(new DescribeUserPoolCommand({ UserPoolId }));

    assertObjectEquals(described.UserPool?.UserAttributeUpdateSettings, {
      AttributesRequireVerificationBeforeUpdate: ["email"],
    });
    assertArrayEmpty(ignoredReasons(stack));
  });

  it("refuses an attribute Cognito has no way to verify", async () => {
    // Given a template naming a nickname, which real Cognito refuses too.
    // When it is deployed.
    const error = await deployFailure(simAwsInEuWest2(), pool("nickname"));

    // Then the failure names the attribute.
    assertStringIncludes(error.message, "nickname");
  });
});
