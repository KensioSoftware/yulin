import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  answerCustomChallenge,
  makeCustomAuthPool,
  startCustomAuth,
} from "../../../../../test/cognito/custom-auth-fixture.js";
import { SimCognitoNotAuthorizedException } from "../../error/sim-cognito.error.js";

describe("spending a sim Cognito auth session", () => {
  it("takes only one of two answers sent at once", async () => {
    // Given a user holding a challenge.
    const pool = await makeCustomAuthPool();
    const challenge = await startCustomAuth(pool);

    // When the right code is sent twice, the second time while the first is
    // still being judged.
    const [first, second] = await Promise.allSettled([
      answerCustomChallenge(pool, challenge, pool.code),
      answerCustomChallenge(pool, challenge, pool.code),
    ]);

    // Then the first signs the user in and the second finds the session spent.
    assertIdentical(first.status, "fulfilled");
    assertNonNullable(first.value.AuthenticationResult);
    assertIdentical(second.status, "rejected");
    assertInstanceOf(second.reason, SimCognitoNotAuthorizedException);
  });

  it("keeps the session when the answer could not be judged", async () => {
    // Given a trigger that fails the first time it judges an answer.
    let failures = 1;
    const pool = await makeCustomAuthPool({
      verify: () => {
        if (failures > 0) {
          failures -= 1;
          throw new Error("The code store is unreachable");
        }

        return { answerCorrect: true };
      },
    });
    const challenge = await startCustomAuth(pool);

    await assertThrowsErrorAsync(async () => {
      await answerCustomChallenge(pool, challenge, pool.code);
    });

    // When the user sends the same answer again.
    const signedIn = await answerCustomChallenge(pool, challenge, pool.code);

    // Then it is still signed in.
    assertNonNullable(signedIn.AuthenticationResult);
  });
});
