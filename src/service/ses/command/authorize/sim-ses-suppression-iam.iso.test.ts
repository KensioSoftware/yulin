import {
  ListSuppressedDestinationsCommand,
  PutSuppressedDestinationCommand,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayLength,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";

describe("SES suppression IAM authorization", () => {
  it("needs a policy on every resource to suppress an address", async () => {
    // Given a Role allowed to suppress an address on `*`. The only resource
    // type real SES gives the suppression commands is a tenant, which is not
    // simulated.
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ses:PutSuppressedDestination"], resource: "*" },
      simAws,
    );

    // When it puts an address on the suppression list.
    await simAws.sesV2().putSuppressedDestination(
      new PutSuppressedDestinationCommand({
        EmailAddress: "someone@example.org",
        Reason: "BOUNCE",
      }),
      { caller: { kind: "arn", arn: role.Arn } },
    );

    // Then the address is on the list.
    assertArrayLength(simAws.sesV2().suppressedDestinations(), 1);
  });

  it("refuses a suppression listing to a policy naming an identity", async () => {
    // Given a Role whose policy names an identity ARN.
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ses:ListSuppressedDestinations"],
        resource: "arn:aws:ses:us-east-1:888888888888:identity/example.com",
      },
      simAws,
    );

    // When it reads the suppression list.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws
        .sesV2()
        .listSuppressedDestinations(new ListSuppressedDestinationsCommand({}), {
          caller: { kind: "arn", arn: role.Arn },
        });
    });

    // Then it is refused.
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
