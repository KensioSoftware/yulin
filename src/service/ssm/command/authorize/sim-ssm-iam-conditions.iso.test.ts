import {
  GetParametersByPathCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { simSsmParameterFactory } from "../../parameter/sim-ssm-parameter.factory.js";

describe("SSM IAM condition keys", () => {
  it.for([
    ["ssm:Overwrite", { Overwrite: true }],
    [
      "ssm:Policies",
      {
        Tier: "Advanced",
        Policies: JSON.stringify([
          {
            Type: "NoChangeNotification",
            Version: "1.0",
            Attributes: { After: "20", Unit: "Days" },
          },
        ]),
      },
    ],
  ] as const)("tells a policy about %s", async ([key, options]) => {
    // Given a Role that may put parameters without the option.
    const simAws = new SimAws();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ssm:PutParameter"],
        condition: { StringEquals: { [key]: "false" } },
      },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;
    const parameter = {
      Name: "/myapp/db-host",
      Type: "String",
      Value: "db.internal",
    } as const;

    // When it creates a parameter plainly, and then uses the option.
    const created = await simAws
      .ssm()
      .putParameter(new PutParameterCommand(parameter), { caller });
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .putParameter(new PutParameterCommand({ ...parameter, ...options }), {
          caller,
        }),
    );

    // Then only the plain write is allowed.
    assertIdentical(created.Version, 1);
    assertInstanceOf(error, SimIamAccessDenied);
  });

  it("tells a policy whether a path listing is recursive", async () => {
    // Given a Role that may list a path one level at a time.
    const simAws = new SimAws();
    await simSsmParameterFactory.make({}, simAws);
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ssm:GetParametersByPath"],
        condition: { StringEquals: { "ssm:Recursive": "false" } },
      },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;

    // When it lists the level, and then everything under it.
    const listed = await simAws
      .ssm()
      .getParametersByPath(new GetParametersByPathCommand({ Path: "/myapp" }), {
        caller,
      });
    const error = await assertThrowsErrorAsync(async () =>
      simAws
        .ssm()
        .getParametersByPath(
          new GetParametersByPathCommand({ Path: "/myapp", Recursive: true }),
          { caller },
        ),
    );

    // Then only the one level is allowed.
    assertArrayLength(listed.Parameters ?? [], 1);
    assertInstanceOf(error, SimIamAccessDenied);
  });
});
