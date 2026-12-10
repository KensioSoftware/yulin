import {
  CreateIdentityProviderCommand,
  CreateUserPoolCommand,
  DescribeIdentityProviderCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEquals,
  assertArrayEmpty,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTypeString,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deployFailure,
  deploySuccess,
  ignoredReasons,
  simAwsInEuWest2,
} from "../../../../test/cognito/cfn-deploy.js";
import { simCognitoAppleProviderDetails } from "../../../../test/cognito/apple-provider-fixture.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * A pool and a Sign in with Apple provider, in the shape the CDK
 * `UserPoolIdentityProviderApple` construct synthesizes: the scopes joined
 * with a space, and the provider named after its type.
 */
function appleResources(
  details: Readonly<Record<string, string>>,
): SimCfnTemplateValueRecord {
  return {
    AppPool: {
      Type: "AWS::Cognito::UserPool",
      Properties: { UserPoolName: "myapp-users" },
    },
    AppleProvider: {
      Type: "AWS::Cognito::UserPoolIdentityProvider",
      Properties: {
        UserPoolId: { Ref: "AppPool" },
        ProviderName: "SignInWithApple",
        ProviderType: "SignInWithApple",
        ProviderDetails: details,
        AttributeMapping: { email: "email", given_name: "firstName" },
      },
    },
  };
}

describe("A Sign in with Apple provider in a sim Cognito pool", () => {
  it("deploys from CloudFormation without ignoring any property", async () => {
    // Given a template declaring a pool and an Apple provider.
    const simAws = simAwsInEuWest2();

    // When it is deployed.
    const stack = await deploySuccess(
      simAws,
      appleResources(simCognitoAppleProviderDetails),
      {
        PoolId: { Value: { Ref: "AppPool" } },
        ProviderName: { Value: { Ref: "AppleProvider" } },
      },
    );

    // Then the pool holds the provider with the details the template set, and
    // nothing in it was set aside.
    assertArrayEquals(ignoredReasons(stack), []);
    assertIdentical(
      stack.outputs.get("ProviderName")?.value,
      "SignInWithApple",
    );

    const userPoolId = stack.outputs.get("PoolId")?.value;
    assertTypeString(userPoolId);

    const provider = simAws
      .cognitoIdentityProvider()
      .userPool(userPoolId)
      .auth.identityProviders.require("SignInWithApple");
    assertIdentical(provider.type.value, "SignInWithApple");
    assertIdentical(provider.displayName, "Apple");
    assertIdentical(provider.details.value("team_id"), "TEAMID1234");
  });

  it("refuses a template missing a detail Apple needs", async () => {
    // Given an Apple provider declared without its key id.
    const { key_id: _keyId, ...withoutKeyId } = simCognitoAppleProviderDetails;

    // When it is deployed.
    const error = await deployFailure(
      simAwsInEuWest2(),
      appleResources(withoutKeyId),
    );

    // Then the refusal names the Resource and the missing detail.
    assertStringIncludes(error.message, "AppleProvider");
    assertStringIncludes(error.message, "ProviderDetails is missing key_id");
  });

  it("is created and described through the SDK", async () => {
    // Given a pool.
    const cognito = simAwsInEuWest2().cognitoIdentityProvider();
    const pool = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: "myapp-users" }),
    );
    const userPoolId = pool.UserPool?.Id;
    assertNonNullable(userPoolId);

    // When an Apple provider is created on it and described.
    await cognito.createIdentityProvider(
      new CreateIdentityProviderCommand({
        UserPoolId: userPoolId,
        ProviderName: "SignInWithApple",
        ProviderType: "SignInWithApple",
        ProviderDetails: { ...simCognitoAppleProviderDetails },
        AttributeMapping: { email: "email" },
      }),
    );
    const described = await cognito.describeIdentityProvider(
      new DescribeIdentityProviderCommand({
        UserPoolId: userPoolId,
        ProviderName: "SignInWithApple",
      }),
    );

    // Then it reports the type and the details it was created with.
    assertIdentical(
      described.IdentityProvider?.ProviderType,
      "SignInWithApple",
    );
    assertObjectEquals(
      described.IdentityProvider.ProviderDetails,
      simCognitoAppleProviderDetails,
    );
    assertObjectEquals(described.IdentityProvider.AttributeMapping, {
      email: "email",
    });
  });

  it("refuses an SDK request missing the Apple team id", async () => {
    // Given a pool.
    const cognito = simAwsInEuWest2().cognitoIdentityProvider();
    const pool = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: "myapp-users" }),
    );
    const { team_id: _teamId, ...withoutTeamId } =
      simCognitoAppleProviderDetails;

    // When an Apple provider is created without a team id.
    const error = await assertThrowsErrorAsync(async () => {
      await cognito.createIdentityProvider(
        new CreateIdentityProviderCommand({
          UserPoolId: pool.UserPool?.Id,
          ProviderName: "SignInWithApple",
          ProviderType: "SignInWithApple",
          ProviderDetails: withoutTeamId,
        }),
      );
    });

    // Then it is refused as invalid, and the pool holds no provider.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "team_id");
    assertArrayEmpty(
      cognito.userPool(pool.UserPool?.Id ?? "").auth.identityProviders.all,
    );
  });
});
