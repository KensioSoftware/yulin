import {
  AdminAddUserToGroupCommand,
  CreateGroupCommand,
  UpdateUserPoolCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  makeTriggerPool,
  makeTriggerUser,
  triggerFunctionArn,
  triggerUsername,
  type SimCognitoTriggerPool,
} from "../../../../../test/cognito/trigger-fixture.js";
import {
  claimsAndScopeOverrideHandler,
  recordingTriggerHandler,
} from "../../../../../test/cognito/trigger-handler-fixture.js";
import {
  signInToTriggerPool,
  triggerTokenClaims,
} from "../../../../../test/cognito/trigger-token-fixture.js";

describe("sim Cognito PreTokenGenerationConfig", () => {
  const adminScope = "aws.cognito.signin.user.admin";

  /** A pool with a V2_0 token trigger, and the fixture's user in it. */
  async function poolWithTokenTrigger(
    handler: (event: unknown) => unknown,
  ): Promise<SimCognitoTriggerPool> {
    const pool = await makeTriggerPool({
      triggers: {
        PreTokenGenerationConfig: {
          LambdaArn: triggerFunctionArn,
          LambdaVersion: "V2_0",
        },
      },
      handler,
    });
    await makeTriggerUser(pool);

    return pool;
  }

  it("sends a V2_0 function the scopes and the group roles", async () => {
    // Given a pool with a V2_0 token trigger, and a user in a group with a
    // role.
    const events: unknown[] = [];
    const pool = await poolWithTokenTrigger(recordingTriggerHandler(events));
    const RoleArn = `arn:aws:iam::111111111111:role/${faker.word.noun()}`;
    await pool.cognito.createGroup(
      new CreateGroupCommand({
        UserPoolId: pool.userPoolId,
        GroupName: "staff",
        RoleArn,
        Precedence: 1,
      }),
    );
    await pool.cognito.adminAddUserToGroup(
      new AdminAddUserToGroupCommand({
        UserPoolId: pool.userPoolId,
        GroupName: "staff",
        Username: triggerUsername,
      }),
    );

    // When the user signs in.
    await signInToTriggerPool(pool);

    // Then the event has the second version's fields.
    assertArrayLength(events, 1);
    assertObjectMatches(events[0], {
      version: "2",
      triggerSource: "TokenGeneration_Authentication",
      request: {
        scopes: [adminScope],
        groupConfiguration: {
          groupsToOverride: ["staff"],
          iamRolesToOverride: [RoleArn],
          preferredRole: RoleArn,
        },
      },
      response: { claimsAndScopeOverrideDetails: null },
    });
  });

  it("customises each token on its own", async () => {
    // Given a function that changes both tokens and the groups.
    const role = `arn:aws:iam::111111111111:role/${faker.word.noun()}`;
    const pool = await poolWithTokenTrigger(
      claimsAndScopeOverrideHandler({
        idTokenGeneration: {
          claimsToAddOrOverride: { plan: { tier: "gold", seats: 12 } },
          claimsToSuppress: ["email"],
        },
        accessTokenGeneration: {
          claimsToAddOrOverride: { tenants: ["acme", "globex"], beta: true },
          scopesToAdd: ["orders:read"],
        },
        groupOverrideDetails: {
          groupsToOverride: ["tenant-admin"],
          iamRolesToOverride: [role],
          preferredRole: role,
        },
      }),
    );

    // When the user signs in.
    const tokens = await signInToTriggerPool(pool);

    // Then the id token has its own changes and the roles.
    const idToken = triggerTokenClaims(tokens.idToken);
    assertObjectEquals(idToken["plan"], { tier: "gold", seats: 12 });
    assertUndefined(idToken["email"]);
    assertUndefined(idToken["tenants"]);
    assertArrayEquals(idToken["cognito:groups"], ["tenant-admin"]);
    assertArrayEquals(idToken["cognito:roles"], [role]);
    assertIdentical(idToken["cognito:preferred_role"], role);

    // And the access token has its own, with the groups and no roles.
    const accessToken = triggerTokenClaims(tokens.accessToken);
    assertArrayEquals(accessToken["tenants"], ["acme", "globex"]);
    assertTrue(accessToken["beta"]);
    assertUndefined(accessToken["plan"]);
    assertIdentical(accessToken["scope"], `${adminScope} orders:read`);
    assertArrayEquals(accessToken["cognito:groups"], ["tenant-admin"]);
    assertUndefined(accessToken["cognito:roles"]);
  });

  it("stops the access token acting for the user without the admin scope", async () => {
    // Given a function that takes the user admin scope away.
    const pool = await poolWithTokenTrigger(
      claimsAndScopeOverrideHandler({
        accessTokenGeneration: { scopesToSuppress: [adminScope] },
      }),
    );

    // When the user signs in and reads itself with the access token.
    const { accessToken } = await signInToTriggerPool(pool);
    const error = await assertThrowsErrorAsync(async () =>
      pool.cognito.getUser({ input: { AccessToken: accessToken } }),
    );

    // Then the token carries no scope, and the pool refuses it.
    assertUndefined(triggerTokenClaims(accessToken)["scope"]);
    assertIdentical(error.name, "NotAuthorizedException");
  });

  it("takes an audience that is the app client and no other", async () => {
    // Given functions writing the aud claim of the access token.
    const audiences = [undefined, faker.string.uuid()];

    await Promise.all(
      audiences.map(async (audience) => {
        const pool = await poolWithTokenTrigger((event) => {
          const { callerContext } = event as {
            callerContext: { clientId: string };
          };

          return claimsAndScopeOverrideHandler({
            accessTokenGeneration: {
              claimsToAddOrOverride: {
                aud: audience ?? callerContext.clientId,
              },
            },
          })(event);
        });

        // When the user signs in.
        if (audience === undefined) {
          const { accessToken } = await signInToTriggerPool(pool);

          // Then the client's own id is written on the token.
          assertIdentical(
            triggerTokenClaims(accessToken)["aud"],
            pool.clientId,
          );
        } else {
          const error = await assertThrowsErrorAsync(async () =>
            signInToTriggerPool(pool),
          );

          // Then any other audience is refused.
          assertIdentical(error.name, "InvalidLambdaResponseException");
          assertStringIncludes(error.message, "aud");
        }
      }),
    );
  });

  it("refuses changes real Cognito would not make", async () => {
    // Given responses with one thing wrong in each.
    const refused = [
      [
        { accessTokenGeneration: { scopesToAdd: ["two words"] } },
        "scopesToAdd",
      ],
      [
        { accessTokenGeneration: { claimsToAddOrOverride: { sub: "x" } } },
        "the reserved claim sub",
      ],
      [
        {
          idTokenGeneration: {
            claimsToAddOrOverride: { email_verified: { yes: true } },
          },
        },
        "email_verified",
      ],
      [
        { groupOverrideDetails: { iamRolesToOverride: [7] } },
        "iamRolesToOverride",
      ],
      [{ groupOverrideDetails: { preferredRole: 7 } }, "preferredRole"],
      ["everything", "claimsAndScopeOverrideDetails that is not an object"],
    ] as const;

    await Promise.all(
      refused.map(async ([details, says]) => {
        const pool = await poolWithTokenTrigger(
          claimsAndScopeOverrideHandler(details),
        );

        // When the user signs in.
        const error = await assertThrowsErrorAsync(async () =>
          signInToTriggerPool(pool),
        );

        // Then the sign-in is refused, saying what was wrong.
        assertIdentical(error.name, "InvalidLambdaResponseException");
        assertStringIncludes(error.message, says);
      }),
    );
  });

  it("refuses a change to the scope claim, naming what changes it", async () => {
    // Given handlers writing and suppressing the scope claim directly.
    const changes = [
      { claimsToAddOrOverride: { scope: adminScope } },
      { claimsToSuppress: ["scope"] },
    ];

    await Promise.all(
      changes.map(async (accessTokenGeneration) => {
        const pool = await poolWithTokenTrigger(
          claimsAndScopeOverrideHandler({ accessTokenGeneration }),
        );

        // When the user signs in.
        const error = await assertThrowsErrorAsync(
          async () => await signInToTriggerPool(pool),
        );

        // Then it is refused, and told which fields change the scopes.
        assertIdentical(error.name, "InvalidLambdaResponseException");
        assertStringIncludes(error.message, "scopesToAdd");
      }),
    );
  });

  it("reads an answer in the version of the event it was sent", async () => {
    // Given a V2_0 handler that finds the pool moved to V1_0 while it runs.
    const pool: SimCognitoTriggerPool = await poolWithTokenTrigger(
      async (event: unknown) => {
        await pool.cognito.updateUserPool(
          new UpdateUserPoolCommand({
            UserPoolId: pool.userPoolId,
            LambdaConfig: { PreTokenGeneration: triggerFunctionArn },
          }),
          {
            // The function's own role may not update a pool.
            caller: {
              kind: "arn",
              arn: `arn:aws:iam::${pool.simAws.defaultAccountId}:root`,
            },
          },
        );

        return claimsAndScopeOverrideHandler({
          idTokenGeneration: { claimsToAddOrOverride: { tenant: "acme" } },
        })(event);
      },
    );

    // When the user signs in.
    const { idToken } = await signInToTriggerPool(pool);

    // Then the V2_0 answer it gave is what the token carries.
    assertIdentical(triggerTokenClaims(idToken)["tenant"], "acme");
  });
});
