import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertTypeString,
} from "@kensio/smartass";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import path from "node:path";
import { describe, it } from "vitest";

/**
 * Slower local integration test. Calls the real CDK CLI to synth the output
 * template file to pass to sim CloudFormation, so the template under test is
 * one CDK actually produced rather than one written by hand.
 */
import { SimAwsHttp } from "../../../../serve/http/sim-aws-http.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { TestCdkProject } from "../../../../util/filesystem/test-cdk-project.js";

const callbackUrl = "https://www.example.com/user/callback";
const appleSubject = "001234.0a1b2c3d4e5f60718293a4b5c6d7e8f9.1234";

describe("Sim CDK Cognito Sign in with Apple local integration", () => {
  it("deploys a CDK Apple provider and signs a user in through it", async () => {
    // Given a CDK stack with a pool, a prefix domain, the Apple provider
    // construct and an app client offering Apple at managed login.
    const cdkProject = new TestCdkProject();
    await cdkProject.writeCdkAppFile(
      `
import * as cdk from "aws-cdk-lib/core";
import * as cognito from "aws-cdk-lib/aws-cognito";

const app = new cdk.App();
const stack = new cdk.Stack(app, "TestStack", {
  env: { account: "111111111111", region: "eu-west-2" },
});

const pool = new cognito.UserPool(stack, "Pool");
pool.addDomain("Domain", { cognitoDomain: { domainPrefix: "myapp-login" } });

const apple = new cognito.UserPoolIdentityProviderApple(stack, "Apple", {
  userPool: pool,
  clientId: "com.example.myapp.signin",
  teamId: "TEAMID1234",
  keyId: "KEYID12345",
  privateKeyValue: cdk.SecretValue.unsafePlainText("placeholder-key"),
  scopes: ["email", "name"],
  attributeMapping: {
    email: cognito.ProviderAttribute.APPLE_EMAIL,
    givenName: cognito.ProviderAttribute.APPLE_FIRST_NAME,
  },
});

const client = pool.addClient("Client", {
  supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.APPLE],
  oAuth: {
    flows: { authorizationCodeGrant: true },
    scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL],
    callbackUrls: ["${callbackUrl}"],
  },
});
client.node.addDependency(apple);

new cdk.CfnOutput(stack, "PoolId", { value: pool.userPoolId });
new cdk.CfnOutput(stack, "ClientId", { value: client.userPoolClientId });

app.synth();
      `,
    );
    const cdkOutDirectory = await cdkProject.synth();

    // When the synthesized template is deployed as CDK wrote it.
    const simAws = new SimAws();
    const scoped = simAws.account("111111111111").region("eu-west-2");
    const stack = await scoped
      .cloudFormation()
      .deployTemplateFile(
        path.join(cdkOutDirectory, "TestStack.template.json"),
      );
    await stack.waitForDeployComplete();

    // Then no Resource property CDK emitted was set aside, the Apple
    // provider's included. The bootstrap version Parameter every CDK stack
    // carries is not a Resource, and is left out.
    assertArrayEquals(
      stack.ignoredProperties
        .filter((ignored) => ignored.logicalId !== "BootstrapVersion")
        .map((ignored) => `${ignored.logicalId} ${ignored.reason}`),
      [],
    );
    assertArrayEquals(
      stack.skippedResources.map((skipped) => skipped.logicalId),
      [],
    );

    const userPoolId = stack.outputs.get("PoolId")?.value;
    const clientId = stack.outputs.get("ClientId")?.value;
    assertTypeString(userPoolId);
    assertTypeString(clientId);

    // And a user signed in at Apple completes the code flow at the domain.
    const cognito = scoped.cognitoIdentityProvider();
    const pool = cognito.userPool(userPoolId);
    pool.auth.identityProviders.require("SignInWithApple").signInAs({
      Subject: appleSubject,
      Claims: { email: "sam@example.com", firstName: "Sam" },
    });

    const http = new SimAwsHttp({ simAws });
    const hosted = "https://myapp-login.auth.eu-west-2.amazoncognito.com";
    const authorized = await http.fetch(
      `${hosted}/oauth2/authorize?${new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: callbackUrl,
        scope: "openid email",
        identity_provider: "SignInWithApple",
      }).toString()}`,
    );
    const location = authorized.headers.get("location");
    assertNonNullable(location);
    const code = new URL(location).searchParams.get("code");
    assertNonNullable(code);

    const exchanged = await http.fetch(`${hosted}/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: clientId,
        code,
        redirect_uri: callbackUrl,
      }).toString(),
    });
    const tokens = (await exchanged.json()) as { id_token: string };

    const verifier = CognitoJwtVerifier.create({
      userPoolId,
      tokenUse: "id",
      clientId,
    });
    verifier.cacheJwks(pool.jwks());
    const claims = await verifier.verify(tokens.id_token);

    assertIdentical(
      claims["cognito:username"],
      `SignInWithApple_${appleSubject}`,
    );
    assertIdentical(claims["email"], "sam@example.com");
    assertIdentical(claims["given_name"], "Sam");
  });
});
