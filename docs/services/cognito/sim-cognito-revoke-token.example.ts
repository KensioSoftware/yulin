/**
 * Signing a user out of one session and leaving another alone.
 */

import {
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  type AuthenticationResultType,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  GetUserCommand,
  InitiateAuthCommand,
  RevokeTokenCommand,
} from "@aws-sdk/client-cognito-identity-provider";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const cognito = simAws.cognitoIdentityProvider();

const pool = await cognito.createUserPool(
  new CreateUserPoolCommand({ PoolName: "myapp-users" }),
);
const userPoolId = pool.UserPool!.Id!;

const appClient = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId: userPoolId,
    ClientName: "web",
    ExplicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH"],
  }),
);
const clientId = appClient.UserPoolClient!.ClientId!;

await cognito.adminCreateUser(
  new AdminCreateUserCommand({ UserPoolId: userPoolId, Username: "alice" }),
);
await cognito.adminSetUserPassword(
  new AdminSetUserPasswordCommand({
    UserPoolId: userPoolId,
    Username: "alice",
    Password: "Sup3rSecret!",
    Permanent: true,
  }),
);

async function signIn(): Promise<AuthenticationResultType> {
  const signedIn = await cognito.initiateAuth(
    new InitiateAuthCommand({
      ClientId: clientId,
      AuthFlow: "USER_PASSWORD_AUTH",
      AuthParameters: { USERNAME: "alice", PASSWORD: "Sup3rSecret!" },
    }),
  );

  return signedIn.AuthenticationResult!;
}

const phone = await signIn();
const laptop = await signIn();

await cognito.revokeToken(
  new RevokeTokenCommand({ ClientId: clientId, Token: phone.RefreshToken! }),
);

try {
  await cognito.getUser(
    new GetUserCommand({ AccessToken: phone.AccessToken! }),
  );
} catch (error) {
  console.log((error as Error).message); // "Access Token has been revoked."
}

const user = await cognito.getUser(
  new GetUserCommand({ AccessToken: laptop.AccessToken! }),
);

console.log(user.Username); // "alice"
