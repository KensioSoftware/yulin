/**
 * A user signing in with a one-time code instead of a password.
 */

import {
  AdminCreateUserCommand,
  CreateUserPoolClientCommand,
  CreateUserPoolCommand,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();
const cognito = simAws.cognitoIdentityProvider();

/**
 * The part of a custom authentication event these handlers read.
 */
interface CustomAuthEvent {
  readonly request: {
    readonly session: readonly { readonly challengeResult: boolean }[];
    readonly privateChallengeParameters: Readonly<Record<string, string>>;
    readonly challengeAnswer: string;
  };
}

// The codes the pool has "sent". A real handler would send an email.
const sentCodes: string[] = [];

const handlers = {
  // Issue tokens for a right answer, and allow three tries at one.
  define: (event: CustomAuthEvent): object => {
    const { session } = event.request;
    const issueTokens = session.at(-1)?.challengeResult === true;

    return {
      ...event,
      response: {
        issueTokens,
        failAuthentication: !issueTokens && session.length >= 3,
        challengeName: "CUSTOM_CHALLENGE",
      },
    };
  },
  create: (event: CustomAuthEvent): object => {
    const code = "482913";

    sentCodes.push(code);

    return {
      ...event,
      response: {
        publicChallengeParameters: { sentTo: "email" },
        privateChallengeParameters: { code },
      },
    };
  },
  verify: (event: CustomAuthEvent): object => {
    const { privateChallengeParameters, challengeAnswer } = event.request;
    const answerCorrect =
      privateChallengeParameters["code"] === challengeAnswer;

    return { ...event, response: { answerCorrect } };
  },
};

const arnPrefix = "arn:aws:lambda:us-east-1:888888888888:function";
const pool = await cognito.createUserPool(
  new CreateUserPoolCommand({
    PoolName: "myapp-users",
    LambdaConfig: {
      DefineAuthChallenge: `${arnPrefix}:define`,
      CreateAuthChallenge: `${arnPrefix}:create`,
      VerifyAuthChallengeResponse: `${arnPrefix}:verify`,
    },
  }),
);

await Promise.all(
  Object.entries(handlers).map(async ([name, handler]) => {
    await lambda.createFunction(
      new CreateFunctionCommand({
        FunctionName: name,
        Role: "arn:aws:iam::888888888888:role/CustomAuthRole",
        Code: { ZipFile: makeLambdaZipFileInput(handler) },
      }),
    );
    await lambda.addPermission(
      new AddPermissionCommand({
        FunctionName: name,
        StatementId: "AllowCognito",
        Action: "lambda:InvokeFunction",
        Principal: "cognito-idp.amazonaws.com",
        SourceArn: pool.UserPool?.Arn,
      }),
    );
  }),
);

const appClient = await cognito.createUserPoolClient(
  new CreateUserPoolClientCommand({
    UserPoolId: pool.UserPool?.Id,
    ClientName: "web",
    ExplicitAuthFlows: ["ALLOW_CUSTOM_AUTH"],
  }),
);

await cognito.adminCreateUser(
  new AdminCreateUserCommand({
    UserPoolId: pool.UserPool?.Id,
    Username: "alice",
    UserAttributes: [{ Name: "email", Value: "alice@example.com" }],
  }),
);

const challenge = await cognito.initiateAuth(
  new InitiateAuthCommand({
    ClientId: appClient.UserPoolClient?.ClientId,
    AuthFlow: "CUSTOM_AUTH",
    AuthParameters: { USERNAME: "alice" },
  }),
);

console.log(challenge.ChallengeName); // "CUSTOM_CHALLENGE"
console.log(challenge.ChallengeParameters?.["sentTo"]); // "email"

const signedIn = await cognito.respondToAuthChallenge(
  new RespondToAuthChallengeCommand({
    ClientId: appClient.UserPoolClient?.ClientId,
    ChallengeName: "CUSTOM_CHALLENGE",
    Session: challenge.Session,
    ChallengeResponses: { USERNAME: "alice", ANSWER: sentCodes.at(-1) ?? "" },
  }),
);

console.log(signedIn.AuthenticationResult?.TokenType); // "Bearer"
