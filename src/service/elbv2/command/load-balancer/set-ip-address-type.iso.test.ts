import { SetIpAddressTypeCommand } from "@aws-sdk/client-elastic-load-balancing-v2";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  simCfnElbV2ShopTemplate,
  updateSimCfnElbV2Shop,
} from "../../cfn/sim-cfn-elbv2-shop-stack.fixture.js";
import { simCfnElbV2Output } from "../../cfn/sim-cfn-elbv2.fixture.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";

describe("ELBv2 SetIpAddressTypeCommand", () => {
  it("changes the address type of a load balancer", async () => {
    // Given a load balancer on the default address type.
    const elbV2 = new SimAws().elbV2();
    const { LoadBalancers: created } = await elbV2.createLoadBalancer({
      input: { Name: "shop-alb" },
    });
    const loadBalancerArn = created?.[0]?.LoadBalancerArn;
    assertNonNullable(loadBalancerArn);

    // When it is changed.
    const output = await elbV2.setIpAddressType(
      new SetIpAddressTypeCommand({
        LoadBalancerArn: loadBalancerArn,
        IpAddressType: "dualstack",
      }),
    );

    // Then the answer and a describe both report it.
    const { LoadBalancers: described } = await elbV2.describeLoadBalancers({
      input: {},
    });
    assertIdentical(output.IpAddressType, "dualstack");
    assertIdentical(described?.[0]?.IpAddressType, "dualstack");

    // And a request naming no type, or one that does not exist, is refused.
    for (const ipAddressType of [undefined, "ipv5"]) {
      assertInstanceOf(
        // oxlint-disable-next-line no-await-in-loop -- one request at a time.
        await assertThrowsErrorAsync(async () => {
          await elbV2.setIpAddressType({
            input: {
              LoadBalancerArn: loadBalancerArn,
              IpAddressType: ipAddressType,
            },
          });
        }),
        SimElbV2ValidationError,
      );
    }
  });

  it("needs its own permission in a stack update", async () => {
    // Given a stack deployed by a Role that may do anything to a load balancer
    // but change its address type.
    const simAws = new SimAws();
    const roleName = "DeployRole";
    const roleArn = `arn:aws:iam::${simAws.defaultAccountId}:role/${roleName}`;
    await simAws.iam().createRole(
      new CreateRoleCommand({
        RoleName: roleName,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { Service: "cloudformation.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        }),
      }),
    );
    await simAws.iam().putRolePolicy(
      new PutRolePolicyCommand({
        RoleName: roleName,
        PolicyName: "deploy",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [
            {
              Effect: "Allow",
              Action: ["cloudformation:*", "elasticloadbalancing:*"],
              Resource: "*",
            },
            {
              Effect: "Deny",
              Action: "elasticloadbalancing:SetIpAddressType",
              Resource: "*",
            },
          ],
        }),
      }),
    );

    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "shop-stack",
      template: simCfnElbV2ShopTemplate({}),
      caller: { kind: "arn", arn: roleArn },
    });
    await stack.waitForDeployComplete();

    // When an update changes the address type.
    const error = await assertThrowsErrorAsync(async () => {
      await updateSimCfnElbV2Shop(simAws, {
        alb: { IpAddressType: "dualstack" },
      });
    });

    // Then it is denied that action, and the address type stays.
    assertStringIncludes(
      error.message,
      "elasticloadbalancing:SetIpAddressType",
    );
    const { LoadBalancers: found } = await simAws
      .elbV2()
      .describeLoadBalancers({
        input: { LoadBalancerArns: [simCfnElbV2Output(stack, "Alb")] },
      });
    assertIdentical(found?.[0]?.IpAddressType, "ipv4");
  });
});
