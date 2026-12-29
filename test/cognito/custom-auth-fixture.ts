/**
 * A pool whose three custom authentication triggers send a one-time code, and
 * the calls that sign a user in through it.
 */

import {
  AdminCreateUserCommand,
  CreateUserPoolClientCommand,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  type CreateUserPoolClientCommandInput,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker";
import { assertNonNullable } from "@kensio/smartass";

import type { SimCognitoAuthenticationOutput } from "../../src/service/cognito/command/auth/auth.command.js";
import {
  makeTriggerPool,
  triggerFunctionArn,
  type SimCognitoTriggerPool,
} from "./trigger-fixture.js";

/** The `LambdaConfig` naming the fixture's function for all three triggers. */
export const customAuthTriggers = {
  DefineAuthChallenge: triggerFunctionArn,
  CreateAuthChallenge: triggerFunctionArn,
  VerifyAuthChallengeResponse: triggerFunctionArn,
} as const;

/** The event a custom authentication handler is given. */
export interface CustomAuthEvent {
  readonly triggerSource: string;
  readonly request: Record<string, unknown> & {
    readonly session: readonly { readonly challengeResult: boolean }[];
    readonly privateChallengeParameters: Record<string, string>;
    readonly challengeAnswer: string;
  };
  readonly response: Record<string, unknown>;
}

/** What one trigger answers with, given its event. */
export type CustomAuthAnswer = (
  event: CustomAuthEvent,
) => Record<string, unknown>;

/** What a test asks for when it wants a pool signing users in with a code. */
export interface SimCognitoCustomAuthInput {
  /** Stands in for the handler deciding what comes next. */
  readonly define?: CustomAuthAnswer;

  /** Stands in for the handler making the challenge. */
  readonly create?: CustomAuthAnswer;

  /** Stands in for the handler judging an answer. */
  readonly verify?: CustomAuthAnswer;
  readonly triggers?: Readonly<Record<string, string>>;
  readonly client?: Partial<CreateUserPoolClientCommandInput>;
}

/** A pool signing a user in with a code, and what its triggers were sent. */
export interface SimCognitoCustomAuthPool extends SimCognitoTriggerPool {
  readonly username: string;
  readonly code: string;

  /** Every event the function was given, in order. */
  readonly events: readonly CustomAuthEvent[];
}

/**
 * Allow three tries at the code, and issue tokens for a right one.
 */
function define({ request }: CustomAuthEvent): Record<string, unknown> {
  const { session } = request;
  const passed = session.at(-1)?.challengeResult === true;

  return {
    issueTokens: passed,
    failAuthentication: !passed && session.length >= 3,
    challengeName: "CUSTOM_CHALLENGE",
  };
}

/**
 * Accept the code the challenge was created with.
 */
function verify({ request }: CustomAuthEvent): Record<string, unknown> {
  return {
    answerCorrect:
      request.privateChallengeParameters["code"] === request.challengeAnswer,
  };
}

/**
 * Build a pool signing its one user in with a code.
 */
export async function makeCustomAuthPool(
  input: SimCognitoCustomAuthInput = {},
): Promise<SimCognitoCustomAuthPool> {
  const code = faker.string.numeric(6);
  const username = faker.string.alpha(12);
  const events: CustomAuthEvent[] = [];
  const answers = new Map<string, CustomAuthAnswer>([
    ["DefineAuthChallenge_Authentication", input.define ?? define],
    [
      "CreateAuthChallenge_Authentication",
      input.create ??
        ((): Record<string, unknown> => ({
          publicChallengeParameters: { sentTo: "email" },
          privateChallengeParameters: { code },
          challengeMetadata: "EMAIL_CODE",
        })),
    ],
    ["VerifyAuthChallengeResponse_Authentication", input.verify ?? verify],
  ]);
  const pool = await makeTriggerPool({
    triggers: input.triggers ?? customAuthTriggers,
    handler: (given: unknown) => {
      const event = given as CustomAuthEvent;

      events.push(structuredClone(event));

      return { ...event, response: answers.get(event.triggerSource)?.(event) };
    },
  });

  await pool.cognito.adminCreateUser(
    new AdminCreateUserCommand({
      UserPoolId: pool.userPoolId,
      Username: username,
      UserAttributes: [{ Name: "email", Value: `${username}@example.com` }],
    }),
  );

  const { UserPoolClient } = await pool.cognito.createUserPoolClient(
    new CreateUserPoolClientCommand({
      UserPoolId: pool.userPoolId,
      ClientName: "passwordless",
      ExplicitAuthFlows: ["ALLOW_CUSTOM_AUTH"],
      ...input.client,
    }),
  );

  assertNonNullable(UserPoolClient?.ClientId);

  return { ...pool, clientId: UserPoolClient.ClientId, username, code, events };
}

/**
 * Start a custom sign-in as the pool's user.
 */
export async function startCustomAuth(
  pool: SimCognitoCustomAuthPool,
  parameters: Readonly<Record<string, string>> = {},
): Promise<SimCognitoAuthenticationOutput> {
  return await pool.cognito.initiateAuth(
    new InitiateAuthCommand({
      ClientId: pool.clientId,
      AuthFlow: "CUSTOM_AUTH",
      AuthParameters: { USERNAME: pool.username, ...parameters },
      ClientMetadata: { step: "initiate" },
    }),
  );
}

/**
 * Answer the challenge a custom sign-in was given.
 */
export async function answerCustomChallenge(
  pool: SimCognitoCustomAuthPool,
  challenge: SimCognitoAuthenticationOutput,
  answer: string,
): Promise<SimCognitoAuthenticationOutput> {
  return await pool.cognito.respondToAuthChallenge(
    new RespondToAuthChallengeCommand({
      ClientId: pool.clientId,
      ChallengeName: "CUSTOM_CHALLENGE",
      Session: challenge.Session,
      ChallengeResponses: { USERNAME: pool.username, ANSWER: answer },
      ClientMetadata: { step: "respond" },
    }),
  );
}
