import { UpdateUserPoolCommand } from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  answerCustomChallenge,
  makeCustomAuthPool,
  startCustomAuth,
} from "../../../../../test/cognito/custom-auth-fixture.js";
import { SimCognitoInvalidLambdaResponseException } from "../../error/sim-cognito-trigger.error.js";
import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";

describe("sim Cognito custom authentication answers", () => {
  it("refuses an answer once the pool has lost its triggers", async () => {
    // Given a user holding a challenge.
    const pool = await makeCustomAuthPool();
    const challenge = await startCustomAuth(pool);

    // When an update leaves out the pool's LambdaConfig before it answers.
    await pool.cognito.updateUserPool(
      new UpdateUserPoolCommand({ UserPoolId: pool.userPoolId }),
    );

    const error = await assertThrowsErrorAsync(async () => {
      await answerCustomChallenge(pool, challenge, pool.code);
    });

    // Then the missing trigger is named.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, "VerifyAuthChallengeResponse");
  });

  it.each([
    ["a string", "otp"],
    ["a list", ["otp"]],
    ["a boolean", true],
  ])(
    "refuses challenge parameters written as %s",
    async (_kind, privateChallengeParameters) => {
      // Given a CreateAuthChallenge that writes no map of parameters.
      const pool = await makeCustomAuthPool({
        create: () => ({ privateChallengeParameters }),
      });

      // When a sign-in reaches it.
      const error = await assertThrowsErrorAsync(async () => {
        await startCustomAuth(pool);
      });

      // Then the field is named.
      assertInstanceOf(error, SimCognitoInvalidLambdaResponseException);
      assertStringIncludes(error.message, "privateChallengeParameters");
    },
  );

  it("keeps its own record of the answers a trigger is shown", async () => {
    // Given a CreateAuthChallenge that marks every earlier answer as right.
    const pool = await makeCustomAuthPool({
      create: ({ request }) => {
        for (const result of request.session) {
          Object.assign(result, { challengeResult: true });
        }

        return {};
      },
    });

    // When a user gets two answers wrong.
    const first = await startCustomAuth(pool);
    const second = await answerCustomChallenge(pool, first, "wrong");

    await answerCustomChallenge(pool, second, "wrong");

    // Then the next decision is made on two wrong answers.
    const decision = pool.events.findLast(({ triggerSource }) =>
      triggerSource.startsWith("DefineAuthChallenge"),
    );

    assertNonNullable(decision);
    assertArrayEquals(
      decision.request.session.map(({ challengeResult }) => challengeResult),
      [false, false],
    );
  });
});
