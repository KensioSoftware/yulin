import {
  AdminDisableUserCommand,
  RespondToAuthChallengeCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  answerCustomChallenge,
  customAuthTriggers,
  makeCustomAuthPool,
  startCustomAuth,
} from "../../../../../test/cognito/custom-auth-fixture.js";
import { SimCognitoInvalidLambdaResponseException } from "../../error/sim-cognito-trigger.error.js";
import {
  SimCognitoInvalidParameterException,
  SimCognitoNotAuthorizedException,
} from "../../error/sim-cognito.error.js";

describe("sim Cognito custom authentication refusals", () => {
  it("refuses the sign-in once the trigger gives up on it", async () => {
    // Given a pool allowing three tries, and a user that has used two.
    const pool = await makeCustomAuthPool();
    const first = await startCustomAuth(pool);
    const second = await answerCustomChallenge(pool, first, "wrong");
    const third = await answerCustomChallenge(pool, second, "wrong");

    // When the last one is wrong too.
    const error = await assertThrowsErrorAsync(async () => {
      await answerCustomChallenge(pool, third, "wrong");
    });

    // Then the sign-in fails the way a wrong password does.
    assertInstanceOf(error, SimCognitoNotAuthorizedException);
    assertIdentical(error.message, "Incorrect username or password.");
  });

  it("refuses a session that has already been answered", async () => {
    // Given a user that has signed in with its code.
    const pool = await makeCustomAuthPool();
    const challenge = await startCustomAuth(pool);

    await answerCustomChallenge(pool, challenge, pool.code);

    // When the same answer is sent again.
    const error = await assertThrowsErrorAsync(async () => {
      await answerCustomChallenge(pool, challenge, pool.code);
    });

    // Then the spent session is refused.
    assertInstanceOf(error, SimCognitoNotAuthorizedException);
  });

  it("refuses a response with no answer in it", async () => {
    // Given a user that has been put a challenge.
    const pool = await makeCustomAuthPool();
    const challenge = await startCustomAuth(pool);

    // When the response leaves the answer out.
    const error = await assertThrowsErrorAsync(async () => {
      await pool.cognito.respondToAuthChallenge(
        new RespondToAuthChallengeCommand({
          ClientId: pool.clientId,
          ChallengeName: "CUSTOM_CHALLENGE",
          Session: challenge.Session,
          ChallengeResponses: { USERNAME: pool.username },
        }),
      );
    });

    // Then it is refused, naming what was missing.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "ANSWER");
  });

  it("refuses the flow on an app client that does not allow it", async () => {
    // Given an app client that allows only choice-based sign-in.
    const pool = await makeCustomAuthPool({
      client: { ExplicitAuthFlows: ["ALLOW_USER_AUTH"] },
    });

    // When a custom sign-in is started through it.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool);
    });

    // Then the client is what refuses it.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "ALLOW_CUSTOM_AUTH");
  });

  it("refuses a pool missing one of the triggers before running any", async () => {
    // Given a pool with nothing to verify an answer with.
    const { DefineAuthChallenge, CreateAuthChallenge } = customAuthTriggers;
    const pool = await makeCustomAuthPool({
      triggers: { DefineAuthChallenge, CreateAuthChallenge },
    });

    // When a custom sign-in is started.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool);
    });

    // Then the missing trigger is named, and the others never ran.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "VerifyAuthChallengeResponse");
    assertArrayEmpty(pool.events);
  });

  it("refuses a flow that starts with SRP", async () => {
    // Given a pool with custom authentication.
    const pool = await makeCustomAuthPool();

    // When the sign-in asks to check a password over SRP first.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool, { CHALLENGE_NAME: "SRP_A", SRP_A: "abc" });
    });

    // Then it is refused by name.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "SRP_A");
  });

  it("refuses a trigger asking for a challenge that is not simulated", async () => {
    // Given a DefineAuthChallenge that goes on to SRP.
    const pool = await makeCustomAuthPool({
      define: () => ({ challengeName: "PASSWORD_VERIFIER" }),
    });

    // When a sign-in reaches it.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool);
    });

    // Then the challenge it asked for is named.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "PASSWORD_VERIFIER");
  });

  it("refuses a trigger that decides nothing", async () => {
    // Given a DefineAuthChallenge that hands back an empty response.
    const pool = await makeCustomAuthPool({ define: () => ({}) });

    // When a sign-in reaches it.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool);
    });

    // Then the response is what is at fault.
    assertInstanceOf(error, SimCognitoInvalidLambdaResponseException);
  });

  it("refuses challenge parameters that are not strings", async () => {
    // Given a CreateAuthChallenge that puts a number among its parameters.
    const pool = await makeCustomAuthPool({
      create: () => ({ privateChallengeParameters: { code: 123_456 } }),
    });

    // When a sign-in reaches it.
    const error = await assertThrowsErrorAsync(async () => {
      await startCustomAuth(pool);
    });

    // Then the field is named.
    assertInstanceOf(error, SimCognitoInvalidLambdaResponseException);
    assertStringIncludes(error.message, "privateChallengeParameters");
  });

  it("takes a challenge with no parameters or name", async () => {
    // Given a CreateAuthChallenge that leaves its response empty.
    const pool = await makeCustomAuthPool({ create: () => ({}) });

    // When a user answers the challenge.
    const challenge = await startCustomAuth(pool);

    await answerCustomChallenge(pool, challenge, "anything");

    // Then the answered challenge carries no metadata.
    assertIdentical(
      JSON.stringify(pool.events[3]?.request.session),
      '[{"challengeName":"CUSTOM_CHALLENGE","challengeResult":false}]',
    );
  });

  it("refuses a user disabled since the challenge was put", async () => {
    // Given a user holding a challenge.
    const pool = await makeCustomAuthPool();
    const challenge = await startCustomAuth(pool);

    // When it is disabled before answering.
    await pool.cognito.adminDisableUser(
      new AdminDisableUserCommand({
        UserPoolId: pool.userPoolId,
        Username: pool.username,
      }),
    );

    const error = await assertThrowsErrorAsync(async () => {
      await answerCustomChallenge(pool, challenge, pool.code);
    });

    // Then the right answer no longer signs it in.
    assertInstanceOf(error, SimCognitoNotAuthorizedException);
  });
});
