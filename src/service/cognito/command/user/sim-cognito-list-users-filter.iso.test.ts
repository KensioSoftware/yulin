import {
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminSetUserPasswordCommand,
  CreateUserPoolCommand,
  ListUsersCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";

describe("sim Cognito ListUsers Filter", () => {
  /**
   * A pool holding alice, bob and carol, created in that order, each at an
   * address of their own under one randomised domain.
   */
  async function simCognitoWithUsers() {
    const cognito = new SimAws().cognitoIdentityProvider();
    const domain = faker.internet.domainName();
    const created = await cognito.createUserPool(
      new CreateUserPoolCommand({ PoolName: "myapp-users" }),
    );

    assertNonNullable(created.UserPool?.Id);

    const userPoolId = created.UserPool.Id;

    const createUser = async (username: string, givenName: string) =>
      await cognito.adminCreateUser(
        new AdminCreateUserCommand({
          UserPoolId: userPoolId,
          Username: username,
          UserAttributes: [
            { Name: "email", Value: `${username}@${domain}` },
            { Name: "given_name", Value: givenName },
          ],
        }),
      );

    // One at a time, so the listing order is the order written here.
    await createUser("alice", "Alice");
    await createUser("bob", "Bob");
    await createUser("carol", "Alicia");

    const usernames = async (filter: string, limit?: number) => {
      const listed = await cognito.listUsers(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          Filter: filter,
          Limit: limit,
        }),
      );

      return (listed.Users ?? []).map((user) => user.Username);
    };

    return { cognito, userPoolId, domain, usernames };
  }

  it("lists the users whose attribute equals the value", async () => {
    // Given a pool with three users at different addresses.
    const { domain, usernames } = await simCognitoWithUsers();

    // When the users at bob's address are listed.
    const listed = await usernames(`email = "bob@${domain}"`);

    // Then only bob comes back.
    assertArrayEquals(listed, ["bob"]);
  });

  it("lists the users whose attribute starts with the value", async () => {
    // Given a pool where alice and carol have given names starting "Ali".
    const { usernames } = await simCognitoWithUsers();

    // When the given name is filtered by that prefix, written in the quoted
    // form the API reference's own example uses.
    const listed = await usernames('"given_name"^="Ali"');

    // Then both come back, in the order they were created.
    assertArrayEquals(listed, ["alice", "carol"]);
  });

  it("compares an address with its case", async () => {
    // Given a pool holding bob at a lower case address.
    const { domain, usernames } = await simCognitoWithUsers();

    // When the address is asked for in capitals.
    const listed = await usernames(`email = "BOB@${domain.toUpperCase()}"`);

    // Then nobody matches, so a caller looking an address up in another case
    // has to ask for that case itself.
    assertArrayEquals(listed, []);
  });

  it("filters on the username, the sub and whether a user is enabled", async () => {
    // Given a pool where bob is disabled.
    const { cognito, userPoolId, usernames } = await simCognitoWithUsers();
    await cognito.adminDisableUser(
      new AdminDisableUserCommand({ UserPoolId: userPoolId, Username: "bob" }),
    );
    const carol = await cognito.listUsers(
      new ListUsersCommand({
        UserPoolId: userPoolId,
        Filter: 'username = "carol"',
      }),
    );
    const carolSub = carol.Users?.[0]?.Attributes?.find(
      (attribute) => attribute.Name === "sub",
    )?.Value;
    assertNonNullable(carolSub);

    // When the users are filtered by each of those.
    // Then each filter finds the user it names.
    assertArrayEquals(await usernames(`sub = "${carolSub}"`), ["carol"]);
    assertArrayEquals(await usernames('status = "Disabled"'), ["bob"]);
    assertArrayEquals(await usernames('status = "Enabled"'), [
      "alice",
      "carol",
    ]);
  });

  it("compares the user status without its case", async () => {
    // Given a pool where alice has a permanent password and the others do not.
    const { cognito, userPoolId, usernames } = await simCognitoWithUsers();
    await cognito.adminSetUserPassword(
      new AdminSetUserPasswordCommand({
        UserPoolId: userPoolId,
        Username: "alice",
        Password: "Sup3rSecret!",
        Permanent: true,
      }),
    );

    // When the status is asked for in lower case.
    const listed = await usernames('cognito:user_status = "confirmed"');

    // Then alice matches, as AWS documents that filter as case insensitive.
    assertArrayEquals(listed, ["alice"]);
  });

  it("reads an escaped quotation mark as part of the value", async () => {
    // Given a pool whose users have no quotation marks in their names.
    const { usernames } = await simCognitoWithUsers();

    // When a value holding an escaped quotation mark is filtered on.
    const listed = await usernames(String.raw`given_name = "Al\"ice"`);

    // Then it is compared as written and matches nobody, rather than being
    // refused as malformed.
    assertArrayEquals(listed, []);
  });

  it("lists every user for an empty filter", async () => {
    // Given a pool with three users.
    const { usernames } = await simCognitoWithUsers();

    // When the filter is empty.
    const listed = await usernames("");

    // Then every user comes back, as AWS documents.
    assertArrayEquals(listed, ["alice", "bob", "carol"]);
  });

  it("pages through the matching users", async () => {
    // Given a pool where alice and carol share a given name prefix.
    const { cognito, userPoolId } = await simCognitoWithUsers();
    const filter = 'given_name ^= "Ali"';

    // When the matches are read one to a page, following each token.
    const first = await cognito.listUsers(
      new ListUsersCommand({
        UserPoolId: userPoolId,
        Filter: filter,
        Limit: 1,
      }),
    );
    const second = await cognito.listUsers(
      new ListUsersCommand({
        UserPoolId: userPoolId,
        Filter: filter,
        Limit: 1,
        PaginationToken: first.PaginationToken,
      }),
    );

    // Then the two pages hold the two matches, and the second ends the list.
    assertArrayEquals(
      [...(first.Users ?? []), ...(second.Users ?? [])].map(
        (user) => user.Username,
      ),
      ["alice", "carol"],
    );
    assertUndefined(second.PaginationToken);
  });

  it("returns no user twice when one starts matching between pages", async () => {
    // Given alice disabled, so bob and carol are the enabled users.
    const { cognito, userPoolId } = await simCognitoWithUsers();
    await cognito.adminDisableUser(
      new AdminDisableUserCommand({
        UserPoolId: userPoolId,
        Username: "alice",
      }),
    );
    const enabledPage = async (paginationToken?: string) =>
      await cognito.listUsers(
        new ListUsersCommand({
          UserPoolId: userPoolId,
          Filter: 'status = "Enabled"',
          Limit: 1,
          PaginationToken: paginationToken,
        }),
      );
    const first = await enabledPage();

    // When alice is enabled before the next page is read.
    await cognito.adminEnableUser(
      new AdminEnableUserCommand({ UserPoolId: userPoolId, Username: "alice" }),
    );
    const second = await enabledPage(first.PaginationToken);

    // Then the second page reads on to carol, past where alice sits.
    assertArrayEquals(
      [...(first.Users ?? []), ...(second.Users ?? [])].map(
        (user) => user.Username,
      ),
      ["bob", "carol"],
    );
    assertUndefined(second.PaginationToken);
  });

  it.each([
    ['custom:tier = "gold"', "cannot search custom:tier"],
    ['locale = "en"', "cannot search locale"],
    ['email != "bob@example.com"', "is not of the form"],
    ["email = bob@example.com", "is not of the form"],
    ['email = "a" and name = "b"', "is not of the form"],
    [`email = "${"a".repeat(260)}"`, "at most 256 characters"],
  ])("refuses the filter %s", async (filter, reason) => {
    // Given a pool with three users.
    const { usernames } = await simCognitoWithUsers();

    // When it is filtered in a way Cognito does not search.
    const error = await assertThrowsErrorAsync(async () => {
      await usernames(filter);
    });

    // Then the filter is refused, saying why, rather than ignored.
    assertInstanceOf(error, SimCognitoInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });
});
