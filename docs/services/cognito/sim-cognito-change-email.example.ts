/**
 * A signed-in user changing its email address and verifying the new one.
 */

import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  GetUserCommand,
  InitiateAuthCommand,
  UpdateUserAttributesCommand,
  VerifyUserAttributeCommand,
} from "@aws-sdk/client-cognito-identity-provider";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const cognito = simAws.cognitoIdentityProvider();

const created = await cognito.createUserPool(
  new CreateUserPoolCommand({
    PoolName: "myapp-users",
    AutoVerifiedAttributes: ["email"],
    UserAttributeUpdateSettings: {
      AttributesRequireVerificationBeforeUpdate: ["email"],
    },
  }),
);
const userPoolId = created.UserPool!.Id!;
const client = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId: userPoolId,
    ClientName: "web",
    ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH"],
  }),
);

await cognito.adminCreateUser(
  new AdminCreateUserCommand({
    UserPoolId: userPoolId,
    Username: "alice",
    UserAttributes: [
      { Name: "email", Value: "alice@example.com" },
      { Name: "email_verified", Value: "true" },
    ],
  }),
);
await cognito.adminSetUserPassword(
  new AdminSetUserPasswordCommand({
    UserPoolId: userPoolId,
    Username: "alice",
    Password: "Sup3rSecret!",
    Permanent: true,
  }),
);

const signedIn = await cognito.initiateAuth(
  new InitiateAuthCommand({
    ClientId: client.UserPoolClient!.ClientId!,
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: "alice", PASSWORD: "Sup3rSecret!" },
  }),
);
const accessToken = signedIn.AuthenticationResult!.AccessToken!;

async function currentEmail(): Promise<string | undefined> {
  const user = await cognito.getUser(
    new GetUserCommand({ AccessToken: accessToken }),
  );

  return user.UserAttributes?.find((each) => each.Name === "email")?.Value;
}

const updated = await cognito.updateUserAttributes(
  new UpdateUserAttributesCommand({
    AccessToken: accessToken,
    UserAttributes: [{ Name: "email", Value: "alice@example.org" }],
  }),
);

console.log(updated.CodeDeliveryDetailsList?.[0]?.AttributeName); // "email"
console.log(await currentEmail()); // "alice@example.com"

await cognito.verifyUserAttribute(
  new VerifyUserAttributeCommand({
    AccessToken: accessToken,
    AttributeName: "email",
    Code: cognito
      .userPool(userPoolId)
      .attributeVerificationCode("alice", "email"),
  }),
);

console.log(await currentEmail()); // "alice@example.org"
