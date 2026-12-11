/**
 * Finding the users of a simulated user pool at one address.
 */

import {
  AdminCreateUserCommand,
  CreateUserPoolCommand,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const cognito = simAws.cognitoIdentityProvider();

const pool = await cognito.createUserPool(
  new CreateUserPoolCommand({ PoolName: "myapp-users" }),
);
const userPoolId = pool.UserPool?.Id;

for (const username of ["alice", "bob"]) {
  await cognito.adminCreateUser(
    new AdminCreateUserCommand({
      UserPoolId: userPoolId,
      Username: username,
      UserAttributes: [{ Name: "email", Value: `${username}@example.com` }],
    }),
  );
}

const listed = await cognito.listUsers(
  new ListUsersCommand({
    UserPoolId: userPoolId,
    Filter: 'email = "bob@example.com"',
  }),
);

console.log(listed.Users?.map((user) => user.Username)); // [ "bob" ]
