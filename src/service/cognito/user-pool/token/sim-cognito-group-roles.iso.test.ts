import {
  AdminAddUserToGroupCommand,
  CreateGroupCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import {
  assertArrayEquals,
  assertIdentical,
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
import { claimsOverrideHandler } from "../../../../../test/cognito/trigger-handler-fixture.js";
import {
  signInToTriggerPool,
  triggerTokenClaims,
} from "../../../../../test/cognito/trigger-token-fixture.js";

interface Group {
  readonly name: string;
  readonly role?: string;
  readonly precedence?: number;
}

describe("sim Cognito group role claims", () => {
  const staffRole = "arn:aws:iam::111111111111:role/staff";
  const adminRole = "arn:aws:iam::111111111111:role/admin";

  /** A pool with a user in each of these groups. */
  async function poolWithGroups(
    groups: readonly Group[],
    triggers: Readonly<Record<string, string>> = {},
    handler?: (event: unknown) => unknown,
  ): Promise<SimCognitoTriggerPool> {
    const pool = await makeTriggerPool({ triggers, handler });
    await makeTriggerUser(pool);

    for (const { name, role, precedence } of groups) {
      // oxlint-disable-next-line no-await-in-loop -- groups are joined in order
      await pool.cognito.createGroup(
        new CreateGroupCommand({
          UserPoolId: pool.userPoolId,
          GroupName: name,
          RoleArn: role,
          Precedence: precedence,
        }),
      );
      // oxlint-disable-next-line no-await-in-loop -- groups are joined in order
      await pool.cognito.adminAddUserToGroup(
        new AdminAddUserToGroupCommand({
          UserPoolId: pool.userPoolId,
          GroupName: name,
          Username: triggerUsername,
        }),
      );
    }

    return pool;
  }

  it("puts the roles and the preferred role on the id token", async () => {
    // Given a user in two groups with roles, the second ranked higher.
    const pool = await poolWithGroups([
      { name: "staff", role: staffRole, precedence: 10 },
      { name: "admin", role: adminRole, precedence: 1 },
    ]);

    // When the user signs in.
    const tokens = await signInToTriggerPool(pool);

    // Then the id token carries both roles and prefers the higher group's.
    const claims = triggerTokenClaims(tokens.idToken);
    assertArrayEquals(
      (claims["cognito:roles"] as string[]).toSorted((one, other) =>
        one.localeCompare(other),
      ),
      [adminRole, staffRole],
    );
    assertIdentical(claims["cognito:preferred_role"], adminRole);

    // And the access token carries the groups alone.
    const access = triggerTokenClaims(tokens.accessToken);
    assertUndefined(access["cognito:roles"]);
    assertUndefined(access["cognito:preferred_role"]);
  });

  it("prefers no role when two groups with different roles tie", async () => {
    // Given a user in two groups of the same precedence.
    const pool = await poolWithGroups([
      { name: "staff", role: staffRole, precedence: 1 },
      { name: "admin", role: adminRole, precedence: 1 },
    ]);

    // When the user signs in.
    const { idToken } = await signInToTriggerPool(pool);
    const claims = triggerTokenClaims(idToken);

    // Then no role is preferred.
    assertUndefined(claims["cognito:preferred_role"]);
  });

  it("carries no role claims for groups without roles", async () => {
    // Given a user in a group with no role.
    const pool = await poolWithGroups([{ name: "staff" }]);

    // When the user signs in.
    const { idToken } = await signInToTriggerPool(pool);
    const claims = triggerTokenClaims(idToken);

    // Then the token names the group alone.
    assertArrayEquals(claims["cognito:groups"], ["staff"]);
    assertUndefined(claims["cognito:roles"]);
    assertUndefined(claims["cognito:preferred_role"]);
  });

  it("replaces the roles with the ones a V1_0 token trigger names", async () => {
    // Given a token trigger that overrides the groups and their roles.
    const pool = await poolWithGroups(
      [{ name: "staff", role: staffRole, precedence: 1 }],
      { PreTokenGeneration: triggerFunctionArn },
      claimsOverrideHandler({
        groupOverrideDetails: {
          groupsToOverride: ["admin"],
          iamRolesToOverride: [adminRole],
          preferredRole: adminRole,
        },
      }),
    );

    // When the user signs in.
    const { idToken } = await signInToTriggerPool(pool);
    const claims = triggerTokenClaims(idToken);

    // Then the token carries the function's groups and roles.
    assertArrayEquals(claims["cognito:groups"], ["admin"]);
    assertArrayEquals(claims["cognito:roles"], [adminRole]);
    assertIdentical(claims["cognito:preferred_role"], adminRole);
  });

  it("drops the roles when a token trigger suppresses the groups", async () => {
    // Given a token trigger that suppresses the groups claim.
    const pool = await poolWithGroups(
      [{ name: "staff", role: staffRole, precedence: 1 }],
      { PreTokenGeneration: triggerFunctionArn },
      claimsOverrideHandler({ claimsToSuppress: ["cognito:groups"] }),
    );

    // When the user signs in.
    const { idToken } = await signInToTriggerPool(pool);
    const claims = triggerTokenClaims(idToken);

    // Then the role claims go with it.
    assertUndefined(claims["cognito:groups"]);
    assertUndefined(claims["cognito:roles"]);
    assertUndefined(claims["cognito:preferred_role"]);
  });
});
