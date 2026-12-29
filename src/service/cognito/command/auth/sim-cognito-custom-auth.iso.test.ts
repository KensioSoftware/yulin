import {
  AdminInitiateAuthCommand,
  AdminRespondToAuthChallengeCommand,
  AdminSetUserPasswordCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertNotEqual,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  answerCustomChallenge,
  makeCustomAuthPool,
  startCustomAuth,
} from "../../../../../test/cognito/custom-auth-fixture.js";

describe("sim Cognito custom authentication", () => {
  it("signs a user in on the answer its triggers accept", async () => {
    // Given a pool whose triggers send the user a code.
    const pool = await makeCustomAuthPool();

    // When the user starts signing in.
    const challenge = await startCustomAuth(pool);

    // Then it is put the challenge, with the public parameters and without
    // the code itself.
    assertIdentical(challenge.ChallengeName, "CUSTOM_CHALLENGE");
    assertObjectEquals(challenge.ChallengeParameters, {
      USERNAME: pool.username,
      sentTo: "email",
    });
    assertUndefined(challenge.AuthenticationResult);

    // And the right code is answered with tokens.
    const signedIn = await answerCustomChallenge(pool, challenge, pool.code);

    assertNonNullable(signedIn.AuthenticationResult?.AccessToken);
    assertNonNullable(signedIn.AuthenticationResult.RefreshToken);
    assertUndefined(signedIn.ChallengeName);
  });

  it("puts another challenge after a wrong answer", async () => {
    // Given a user that has started signing in.
    const pool = await makeCustomAuthPool();
    const first = await startCustomAuth(pool);

    // When it gets the code wrong.
    const second = await answerCustomChallenge(pool, first, "wrong");

    // Then the triggers put the challenge again, on a session of its own.
    assertIdentical(second.ChallengeName, "CUSTOM_CHALLENGE");
    assertNotEqual(second.Session, first.Session);

    // And the right code still signs it in.
    const signedIn = await answerCustomChallenge(pool, second, pool.code);

    assertNonNullable(signedIn.AuthenticationResult);
  });

  it("gives each trigger what it needs to decide", async () => {
    // Given a pool with an app client on the legacy user existence errors.
    const pool = await makeCustomAuthPool();

    // When a user signs in at the second try.
    const first = await startCustomAuth(pool);
    const second = await answerCustomChallenge(pool, first, "wrong");

    await answerCustomChallenge(pool, second, pool.code);

    // Then the triggers ran in the order real Cognito runs them in.
    assertArrayEquals(
      pool.events.map(({ triggerSource }) => triggerSource.split("_", 1)[0]),
      [
        "DefineAuthChallenge",
        "CreateAuthChallenge",
        "VerifyAuthChallengeResponse",
        "DefineAuthChallenge",
        "CreateAuthChallenge",
        "VerifyAuthChallengeResponse",
        "DefineAuthChallenge",
      ],
    );

    const [defined, created, verified, redefined] = pool.events;

    assertNonNullable(defined);
    assertNonNullable(created);
    assertNonNullable(verified);
    assertNonNullable(redefined);

    // And the first pair saw no answered challenges and no client metadata,
    // because InitiateAuth's is not passed on to them.
    const { userAttributes } = defined.request;

    assertObjectEquals(defined.request, { userAttributes, session: [] });
    assertObjectEquals(defined.response, {
      challengeName: null,
      issueTokens: null,
      failAuthentication: null,
    });
    assertObjectEquals(created.request, {
      userAttributes,
      challengeName: "CUSTOM_CHALLENGE",
      session: [],
    });

    // And the answer was checked against what was put aside for it.
    assertObjectEquals(verified.request, {
      userAttributes,
      privateChallengeParameters: { code: pool.code },
      challengeAnswer: "wrong",
      clientMetadata: { step: "respond" },
    });

    // And the verdict is what the next decision was made on.
    assertObjectEquals(redefined.request, {
      userAttributes,
      session: [
        {
          challengeName: "CUSTOM_CHALLENGE",
          challengeResult: false,
          challengeMetadata: "EMAIL_CODE",
        },
      ],
      clientMetadata: { step: "respond" },
    });
  });

  it("issues tokens outright where the trigger says to", async () => {
    // Given a pool whose DefineAuthChallenge asks for no challenge at all.
    const pool = await makeCustomAuthPool({
      define: () => ({ issueTokens: true }),
    });

    // When a user starts signing in.
    const signedIn = await startCustomAuth(pool);

    // Then it is signed in by that one request.
    assertNonNullable(signedIn.AuthenticationResult?.IdToken);
  });

  it("signs a user in through the admin operations", async () => {
    // Given a user with a permanent password, which the flow never reads.
    const pool = await makeCustomAuthPool();

    await pool.cognito.adminSetUserPassword(
      new AdminSetUserPasswordCommand({
        UserPoolId: pool.userPoolId,
        Username: pool.username,
        Password: faker.internet.password({ length: 20, prefix: "aA1!" }),
        Permanent: true,
      }),
    );

    // When a backend starts the sign-in, naming the first challenge.
    const challenge = await pool.cognito.adminInitiateAuth(
      new AdminInitiateAuthCommand({
        UserPoolId: pool.userPoolId,
        ClientId: pool.clientId,
        AuthFlow: "CUSTOM_AUTH",
        AuthParameters: {
          USERNAME: pool.username,
          CHALLENGE_NAME: "CUSTOM_CHALLENGE",
        },
      }),
    );

    // Then it can answer the challenge for the user.
    const signedIn = await pool.cognito.adminRespondToAuthChallenge(
      new AdminRespondToAuthChallengeCommand({
        UserPoolId: pool.userPoolId,
        ClientId: pool.clientId,
        ChallengeName: "CUSTOM_CHALLENGE",
        Session: challenge.Session,
        ChallengeResponses: { USERNAME: pool.username, ANSWER: pool.code },
      }),
    );

    assertNonNullable(signedIn.AuthenticationResult);
  });

  it("tells the triggers the user was found on a hiding client", async () => {
    // Given an app client that hides whether a user exists.
    const pool = await makeCustomAuthPool({
      client: { PreventUserExistenceErrors: "ENABLED" },
    });

    // When a user the pool holds starts signing in.
    await startCustomAuth(pool);

    // Then each trigger is told it was found.
    assertArrayEquals(
      pool.events.map(({ request }) => request["userNotFound"]),
      [false, false],
    );
  });
});
