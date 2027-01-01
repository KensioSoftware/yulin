import {
  DescribeTargetGroupAttributesCommand,
  ModifyTargetGroupAttributesCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  assertArrayIncludes,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimElbV2InvalidConfigurationRequestException,
  SimElbV2ValidationError,
} from "../../error/sim-elbv2.error.js";
import {
  createFixtureIpTargetGroup,
  createFixtureLambdaTargetGroup,
} from "../../sim-elbv2.fixture.js";
import type { SimElbV2 } from "../../sim-elbv2.js";

/**
 * The attributes of a target group, by key.
 */
async function attributesOf(
  elbV2: SimElbV2,
  targetGroupArn: string,
): Promise<ReadonlyMap<string, string>> {
  const { Attributes: attributes = [] } =
    await elbV2.describeTargetGroupAttributes(
      new DescribeTargetGroupAttributesCommand({
        TargetGroupArn: targetGroupArn,
      }),
    );

  return new Map(attributes.map(({ Key, Value }) => [Key, Value]));
}

describe("ELBv2 target group attributes", () => {
  it("describes the attributes each type of target group has", async () => {
    // Given a target group of each type.
    const elbV2 = new SimAws().elbV2();
    const lambdaGroup = await createFixtureLambdaTargetGroup(elbV2);
    const ipGroup = await createFixtureIpTargetGroup(elbV2);

    // When their attributes are described.
    const ofLambda = await attributesOf(elbV2, lambdaGroup);
    const ofIp = await attributesOf(elbV2, ipGroup);

    // Then each has its own, at the defaults real ELB gives them.
    assertIdentical(
      ofLambda.get("lambda.multi_value_headers.enabled"),
      "false",
    );
    assertUndefined(ofLambda.get("deregistration_delay.timeout_seconds"));
    assertUndefined(ofIp.get("lambda.multi_value_headers.enabled"));
    assertIdentical(ofIp.get("deregistration_delay.timeout_seconds"), "300");
    assertIdentical(ofIp.get("load_balancing.algorithm.type"), "round_robin");
    assertIdentical(ofIp.get("stickiness.type"), "lb_cookie");
  });

  it("changes the attributes a request names and leaves the rest", async () => {
    // Given an address target group.
    const elbV2 = new SimAws().elbV2();
    const targetGroupArn = await createFixtureIpTargetGroup(elbV2);

    // When three attributes are changed.
    const changed = await elbV2.modifyTargetGroupAttributes(
      new ModifyTargetGroupAttributesCommand({
        TargetGroupArn: targetGroupArn,
        Attributes: [
          { Key: "stickiness.enabled", Value: "true" },
          { Key: "slow_start.duration_seconds", Value: "30" },
          {
            Key: "target_group_health.dns_failover.minimum_healthy_targets.count",
            Value: "off",
          },
        ],
      }),
    );

    // Then the answer reports the change, and a describe reports it with the
    // others at their defaults.
    assertArrayIncludes(
      changed.Attributes?.map(({ Key, Value }) => `${Key}=${Value}`) ?? [],
      "slow_start.duration_seconds=30",
    );
    const attributes = await attributesOf(elbV2, targetGroupArn);
    assertIdentical(attributes.get("stickiness.enabled"), "true");
    assertIdentical(
      attributes.get("deregistration_delay.timeout_seconds"),
      "300",
    );
  });

  it("refuses a value or a key the target group does not take", async () => {
    // Given an address target group.
    const elbV2 = new SimAws().elbV2();
    const targetGroupArn = await createFixtureIpTargetGroup(elbV2);
    const refused = [
      ["lambda.multi_value_headers.enabled", "true"],
      ["stickiness.enabled", "yes"],
      ["deregistration_delay.timeout_seconds", "3601"],
      ["slow_start.duration_seconds", "29"],
      ["slow_start.duration_seconds", "soon"],
      ["stickiness.app_cookie.cookie_name", "AWSALBAPP-0"],
    ] as const;

    // When each is set beside an attribute that would be taken.
    const errors = await Promise.all(
      refused.map(
        async ([key, value]) =>
          await assertThrowsErrorAsync(async () => {
            await elbV2.modifyTargetGroupAttributes(
              new ModifyTargetGroupAttributesCommand({
                TargetGroupArn: targetGroupArn,
                Attributes: [
                  { Key: "stickiness.enabled", Value: "true" },
                  { Key: key, Value: value },
                ],
              }),
            );
          }),
      ),
    );

    // Then each is refused by name, and nothing was changed.
    for (const error of errors) {
      assertInstanceOf(error, SimElbV2InvalidConfigurationRequestException);
    }

    for (const [key] of refused) {
      assertStringIncludes(
        errors.map(({ message }) => message).join("\n"),
        `Attribute '${key}'`,
      );
    }

    const attributes = await attributesOf(elbV2, targetGroupArn);
    assertIdentical(attributes.get("stickiness.enabled"), "false");
  });

  it("refuses a routing algorithm the other attributes rule out", async () => {
    // Given an address target group.
    const elbV2 = new SimAws().elbV2();
    const targetGroupArn = await createFixtureIpTargetGroup(elbV2);
    const modify = async (
      ...attributes: readonly (readonly [string, string])[]
    ): Promise<void> => {
      await elbV2.modifyTargetGroupAttributes({
        input: {
          TargetGroupArn: targetGroupArn,
          Attributes: attributes.map(([Key, Value]) => ({ Key, Value })),
        },
      });
    };
    const algorithm = "load_balancing.algorithm.type";
    const mitigation = "load_balancing.algorithm.anomaly_mitigation";

    // When each attribute is set against the algorithm already there, or the
    // algorithm is set against the attribute.
    const errors = [
      await assertThrowsErrorAsync(async () => {
        await modify([mitigation, "on"]);
      }),
    ];
    await modify(["slow_start.duration_seconds", "30"]);
    errors.push(
      await assertThrowsErrorAsync(async () => {
        await modify([algorithm, "least_outstanding_requests"]);
      }),
    );
    await modify(
      ["slow_start.duration_seconds", "0"],
      ["stickiness.enabled", "true"],
      [algorithm, "least_outstanding_requests"],
    );
    errors.push(
      await assertThrowsErrorAsync(async () => {
        await modify([algorithm, "weighted_random"]);
      }),
    );

    // Then each is refused, and the group keeps what it had.
    for (const error of errors) {
      assertInstanceOf(error, SimElbV2InvalidConfigurationRequestException);
      assertStringIncludes(error.message, algorithm);
    }

    const attributes = await attributesOf(elbV2, targetGroupArn);
    assertIdentical(attributes.get(algorithm), "least_outstanding_requests");
    assertIdentical(attributes.get(mitigation), "off");

    // And a request that settles all of them at once is taken.
    await modify(
      ["stickiness.enabled", "false"],
      [algorithm, "weighted_random"],
      [mitigation, "on"],
    );
    const settled = await attributesOf(elbV2, targetGroupArn);
    assertIdentical(settled.get(mitigation), "on");
  });

  it("refuses a request that leaves something out", async () => {
    // Given a target group.
    const elbV2 = new SimAws().elbV2();
    const targetGroupArn = await createFixtureIpTargetGroup(elbV2);

    // When requests leave out what they have to name.
    const errors = [
      await assertThrowsErrorAsync(async () => {
        await elbV2.describeTargetGroupAttributes({ input: {} });
      }),
      await assertThrowsErrorAsync(async () => {
        await elbV2.modifyTargetGroupAttributes({ input: {} });
      }),
      await assertThrowsErrorAsync(async () => {
        await elbV2.modifyTargetGroupAttributes({
          input: { TargetGroupArn: targetGroupArn },
        });
      }),
      await assertThrowsErrorAsync(async () => {
        await elbV2.modifyTargetGroupAttributes({
          input: {
            TargetGroupArn: targetGroupArn,
            Attributes: [{ Key: "stickiness.enabled" }],
          },
        });
      }),
    ];

    // Then each is a validation failure.
    for (const error of errors) {
      assertInstanceOf(error, SimElbV2ValidationError);
    }
  });
});
